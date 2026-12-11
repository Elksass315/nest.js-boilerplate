import type { DynamicModule, INestApplicationContext, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';

/**
 * Creates a worker application context that logs through the same pino logger as the API.
 * Logs are buffered only until the pino logger is installed, then flushed to stdout.
 */
export async function createWorkerContext(
  module: Type<unknown> | DynamicModule,
): Promise<INestApplicationContext> {
  const context = await NestFactory.createApplicationContext(module, { bufferLogs: true });
  try {
    context.useLogger(context.get(Logger));
    context.flushLogs();
    context.enableShutdownHooks(['SIGINT', 'SIGTERM']);
  } catch (error: unknown) {
    await context.close();
    throw error;
  }
  return context;
}
