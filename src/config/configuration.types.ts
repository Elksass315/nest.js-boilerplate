import type { DatabaseConfig } from '@/database/config/database.config';
import type { RedisConfig } from '@/redis/config/redis.config';

import type { CapabilityConfiguration } from './capability-configuration';

export type NodeEnvironment = 'development' | 'test' | 'staging' | 'production';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
export type SwaggerDocsAccess = 'public' | 'basic' | 'disabled';
export type FileStorageDriver = 'local' | 's3';
export type AdminTwoStepMode = 'forced' | 'optional';

export interface AppConfig {
  nodeEnv: NodeEnvironment;
  name: string;
  baseUrl: string;
  port: number;
  apiPrefix: string;
}

export interface CorsConfig {
  origins: string[];
}

export interface LoggingConfig {
  level: LogLevel;
}

export interface ObservabilityConfig {
  enabled: boolean;
  serviceName: string;
  endpoint: string;
  metricExportIntervalMs: number;
  exportTimeoutMs: number;
}

export interface RetentionConfig {
  enabled: boolean;
  intervalMs: number;
  batchSize: number;
  authTokenDays: number;
  sessionDays: number;
  mailDays: number;
  outboxDays: number;
  outboxFailureDays: number;
}

export interface SentryConfig {
  enabled: boolean;
  dsn: string;
  environment: string;
  release: string;
  tracesSampleRate: number;
  debug: boolean;
}

export interface SwaggerConfig {
  access: SwaggerDocsAccess;
  username: string;
  password: string;
}

export interface RateLimitConfig {
  global: RateLimitPolicy;
  authentication: RateLimitPolicy;
  otp: RateLimitPolicy;
  recovery: RateLimitPolicy;
  emailDelivery: RateLimitPolicy;
  trustedProxyIps: string[];
}

interface RateLimitPolicy {
  ttlMs: number;
  max: number;
}

export interface I18nConfig {
  fallbackLanguage: string;
  supportedLanguages: string[];
  headerLanguage: string;
}

export interface AuthConfig {
  accessTokenSecret: string;
  tokenIssuer: string;
  tokenAudience: string;
  accessTokenTtlSeconds: number;
  principalCacheTtlSeconds: number;
  sessionTtlSeconds: number;
  verificationCodeTtlSeconds: number;
  verificationCodeMaxAttempts: number;
  passwordResetTokenTtlSeconds: number;
  maxActiveSessions: number;
  maxFailedLoginAttempts: number;
  loginLockSeconds: number;
  twoStepCodeTtlSeconds: number;
  twoStepMaxAttempts: number;
  recoveryCodeCount: number;
  adminTwoStepMode: AdminTwoStepMode;
}

export interface MailConfig {
  enabled: boolean;
  fromAddress: string;
  fromName: string;
  actionBaseUrl: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpRequireTls: boolean;
  smtpUsername: string;
  smtpPassword: string;
  maxRetries: number;
  retryDelayMs: number;
  workerConcurrency: number;
  smtpConnectionTimeoutMs: number;
  smtpSocketTimeoutMs: number;
  branding: {
    primaryColor: string;
    secondaryColor: string;
    logoUrl: string;
    companyName: string;
    supportEmail: string;
  };
}

export interface InvitationsConfig {
  baseUrl: string;
  ttlHours: number;
  maxSends: number;
  resendCooldownSeconds: number;
}

export interface FilesConfig {
  writeDriver: FileStorageDriver;
  readDrivers: FileStorageDriver[];
  localRoot: string;
  uploadExpirationMs: number;
  signedUrlTtlSeconds: number;
  workerConcurrency: number;
  maxRetries: number;
  retryDelayMs: number;
  metadataRetentionDays: number;
  userAvatar: {
    maxBytes: number;
    maxWidth: number;
    maxHeight: number;
    maxPixels: number;
  };
  s3: {
    bucket: string;
    region: string;
    endpoint: string;
    forcePathStyle: boolean;
    cdnUrl: string;
    accessKeyId: string;
    secretAccessKey: string;
    serverSideEncryption: 'AES256' | 'aws:kms';
    kmsKeyId: string;
  };
}

export interface AppConfiguration extends CapabilityConfiguration {
  app: AppConfig;
  cors: CorsConfig;
  logging: LoggingConfig;
  observability: ObservabilityConfig;
  retention: RetentionConfig;
  swagger: SwaggerConfig;
  rateLimit: RateLimitConfig;
  i18n: I18nConfig;
  auth: AuthConfig;
  mail: MailConfig;
  database: DatabaseConfig;
  redis: RedisConfig;
}

export type MailWorkerConfiguration = Pick<
  AppConfiguration,
  'app' | 'logging' | 'mail' | 'database' | 'redis'
>;
