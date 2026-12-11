import { InjectQueue } from '@nestjs/bullmq';
import { Optional } from '@nestjs/common';
import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';

import { OutboxMessageEntity } from './outbox.entity';
import { OutboxRepository } from './outbox.repository';
import {
  OUTBOX_MAIL_QUEUE,
  OUTBOX_QUEUE,
  queueRetryOptions,
  type QueueRetryOptions,
} from './outbox.types';
import {
  OUTBOX_CAPABILITY_PUBLISHER,
  type OutboxCapabilityPublisher,
} from './outbox-capability-publisher';
import { Inject } from '@nestjs/common';
import { WorkerHeartbeatService } from '../worker/worker-heartbeat.service';
import { OperationalMetricsService } from '@/observability/operational-metrics';
import { withTelemetrySpan } from '@/observability/telemetry';
import type { AppConfiguration } from '@/config/configuration.types';

@Injectable()
export class OutboxWorkerService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxWorkerService.name);
  private timer: NodeJS.Timeout | undefined;
  private stopping = false;

  public constructor(
    private readonly repository: OutboxRepository,
    @InjectQueue(OUTBOX_QUEUE) private readonly queue: Queue,
    @InjectQueue(OUTBOX_MAIL_QUEUE) private readonly mailQueue: Queue,
    private readonly heartbeat: WorkerHeartbeatService,
    private readonly config: ConfigService<AppConfiguration, true>,
    @Optional() private readonly metrics?: OperationalMetricsService,
    @Optional()
    @Inject(OUTBOX_CAPABILITY_PUBLISHER)
    private readonly capabilityPublisher?: OutboxCapabilityPublisher,
  ) {}

  public onModuleInit(): void {
    this.heartbeat.start('outbox-worker');
    void this.relay();
    this.timer = setInterval(() => void this.relay(), 1000);
  }

  public async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.queue.close();
    await this.mailQueue.close();
    await this.capabilityPublisher?.close();
    await this.heartbeat.stop('outbox-worker');
  }

  private async relay(): Promise<void> {
    if (this.stopping) return;
    const records = await this.repository.claimBatch(50, 30_000);
    await Promise.all(records.map((record) => this.publish(record)));
  }

  public async publish(record: OutboxMessageEntity): Promise<void> {
    try {
      await withTelemetrySpan('outbox.publish', { 'outbox.topic': record.topic }, async () => {
        this.metrics?.recordOutboxAge(
          record.createdAt instanceof Date
            ? Math.max(0, Date.now() - record.createdAt.getTime())
            : 0,
        );
        if (this.capabilityPublisher?.supports(record.topic)) {
          await this.capabilityPublisher.publish(record);
          if (record.leaseToken) await this.repository.markPublished(record.id, record.leaseToken);
          this.metrics?.recordOutbox('published');
          return;
        }
        let destination = this.queue;
        let retry: Partial<QueueRetryOptions> = {};
        let name: string = record.topic;
        let data: object = {
          messageId: record.id,
          topic: record.topic,
          version: record.version,
          payload: record.payload,
          correlationId: record.correlationId,
        };
        switch (record.topic) {
          case 'mail.send':
            destination = this.mailQueue;
            name = 'send-mail';
            data = record.payload;
            retry = queueRetryOptions(
              this.config.getOrThrow('mail.maxRetries', { infer: true }),
              this.config.getOrThrow('mail.retryDelayMs', { infer: true }),
            );
            break;
        }
        await destination.add(name, data, {
          ...retry,
          jobId: record.id,
          removeOnComplete: { age: 86_400 },
          removeOnFail: { age: 604_800 },
        });
        if (record.leaseToken) await this.repository.markPublished(record.id, record.leaseToken);
        this.metrics?.recordOutbox('published');
      });
    } catch (error: unknown) {
      this.metrics?.recordOutbox('failed');
      this.logger.warn(
        { errorType: error instanceof Error ? error.name : 'UnknownError', messageId: record.id },
        'Outbox publication deferred',
      );
    }
  }
}
