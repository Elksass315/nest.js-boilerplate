import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';

import { createWorkerContext } from './worker-bootstrap';

class TestWorkerModule {}

describe(createWorkerContext.name, () => {
  const pinoLogger = { log: jest.fn() };
  const context = {
    get: jest.fn(),
    useLogger: jest.fn(),
    flushLogs: jest.fn(),
    enableShutdownHooks: jest.fn(),
    close: jest.fn().mockResolvedValue(undefined),
  };
  let createApplicationContext: jest.SpyInstance;

  beforeEach(() => {
    context.get.mockReturnValue(pinoLogger);
    createApplicationContext = jest
      .spyOn(NestFactory, 'createApplicationContext')
      .mockResolvedValue(context as never);
  });

  afterEach(() => jest.resetAllMocks());

  it('installs the pino logger, flushes buffered logs, and enables shutdown hooks', async () => {
    await expect(createWorkerContext(TestWorkerModule)).resolves.toBe(context);

    expect(createApplicationContext).toHaveBeenCalledWith(TestWorkerModule, { bufferLogs: true });
    expect(context.get).toHaveBeenCalledWith(Logger);
    expect(context.useLogger).toHaveBeenCalledWith(pinoLogger);
    expect(context.flushLogs).toHaveBeenCalledTimes(1);
    expect(context.useLogger.mock.invocationCallOrder[0]).toBeLessThan(
      context.flushLogs.mock.invocationCallOrder[0] ?? 0,
    );
    expect(context.enableShutdownHooks).toHaveBeenCalledWith(['SIGINT', 'SIGTERM']);
  });

  it('closes the context and rethrows when the logger cannot be installed', async () => {
    const failure = new Error('logger missing');
    context.get.mockImplementation(() => {
      throw failure;
    });
    context.close.mockResolvedValue(undefined);

    await expect(createWorkerContext(TestWorkerModule)).rejects.toBe(failure);

    expect(context.close).toHaveBeenCalledTimes(1);
    expect(context.flushLogs).not.toHaveBeenCalled();
  });

  it('propagates context creation failures to the caller', async () => {
    const failure = new Error('startup failed');
    createApplicationContext.mockRejectedValueOnce(failure);

    await expect(createWorkerContext(TestWorkerModule)).rejects.toBe(failure);
  });
});
