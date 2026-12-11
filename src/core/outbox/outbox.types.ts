export type OutboxTopic = 'mail.send' | 'file.delete' | 'file.migration-source-delete';
export type OutboxStatus = 'pending' | 'processing' | 'published' | 'failed';

export type OutboxPayload = object;

export const OUTBOX_QUEUE = 'outbox-relay';
/** Queue used by the outbox relay for durable mail delivery requests. */
export const OUTBOX_MAIL_QUEUE = 'mail';
/** Queue used by the outbox relay for durable file cleanup requests. */
export const OUTBOX_FILE_QUEUE = 'files';

export interface QueueRetryOptions {
  attempts: number;
  backoff: { type: 'exponential'; delay: number };
}

/**
 * BullMQ job options for a bounded retry policy. `maxAttempts` is the total number of
 * executions (including the first); the delay doubles after every failed attempt.
 */
export function queueRetryOptions(maxAttempts: number, baseDelayMs: number): QueueRetryOptions {
  return { attempts: maxAttempts, backoff: { type: 'exponential', delay: baseDelayMs } };
}
