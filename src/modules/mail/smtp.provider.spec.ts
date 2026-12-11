import type { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';

import type { MailWorkerConfiguration } from '@/config/configuration.types';

import { SmtpProvider } from './smtp.provider';

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: {
    createTransport: jest.fn(() => ({ sendMail: jest.fn(), verify: jest.fn(), close: jest.fn() })),
  },
}));

function createConfig(
  overrides: Record<string, unknown>,
): ConfigService<MailWorkerConfiguration, true> {
  const values: Record<string, unknown> = {
    'mail.smtpHost': 'smtp.example.com',
    'mail.smtpPort': 587,
    'mail.smtpSecure': false,
    'mail.smtpRequireTls': false,
    'mail.smtpUsername': '',
    'mail.smtpPassword': '',
    'mail.smtpConnectionTimeoutMs': 10000,
    'mail.smtpSocketTimeoutMs': 30000,
    ...overrides,
  };
  return {
    getOrThrow: (key: string) => values[key],
  } as unknown as ConfigService<MailWorkerConfiguration, true>;
}

describe(SmtpProvider.name, () => {
  const createTransport = nodemailer.createTransport as unknown as jest.Mock;

  afterEach(() => jest.clearAllMocks());

  it('passes requireTLS=true so STARTTLS is mandatory on a plain connection', () => {
    new SmtpProvider(createConfig({ 'mail.smtpRequireTls': true }));

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ port: 587, secure: false, requireTLS: true }),
    );
  });

  it('keeps requireTLS=false and implicit TLS independent', () => {
    new SmtpProvider(createConfig({ 'mail.smtpSecure': true, 'mail.smtpPort': 465 }));

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ port: 465, secure: true, requireTLS: false }),
    );
  });
});
