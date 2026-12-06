import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';

import type { AppConfiguration } from '@/config/configuration.types';
import { REDIS_CLIENT } from '@/redis/redis.constants';

import type { AuthenticatedPrincipal } from './authorization.types';

/**
 * An entry written this close after an invalidation is ignored. Invalidations may be recorded
 * inside a transaction that has not committed yet, so a concurrent request can still read the old
 * rows; the grace window keeps that read from being trusted.
 */
const INVALIDATION_GRACE_MS = 5000;

interface CachedPrincipal {
  cachedAt: number;
  principal: AuthenticatedPrincipal & { sessionId: string };
}

/**
 * Short-lived Redis copy of the principal the access guard builds from the session, user, role,
 * and permission tables. Revocation stays immediate through per-session and per-user
 * invalidation markers; every Redis failure falls back to the database path.
 */
@Injectable()
export class PrincipalCacheService {
  private readonly logger = new Logger(PrincipalCacheService.name);

  private readonly ttlSeconds: number;

  public constructor(
    config: ConfigService<AppConfiguration, true>,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis,
  ) {
    this.ttlSeconds = config.getOrThrow('auth.principalCacheTtlSeconds', { infer: true });
  }

  public async get(
    sessionId: string,
    userId: string,
  ): Promise<CachedPrincipal['principal'] | null> {
    if (!this.redis || this.ttlSeconds === 0) return null;
    try {
      const [entry, sessionMarker, userMarker] = await this.redis.mget(
        this.principalKey(sessionId),
        this.sessionMarkerKey(sessionId),
        this.userMarkerKey(userId),
      );
      if (!entry) return null;
      const cached = this.parse(entry);
      if (!cached) return null;
      const invalidatedAt = Math.max(Number(sessionMarker ?? 0), Number(userMarker ?? 0));
      if (invalidatedAt > 0 && cached.cachedAt <= invalidatedAt + INVALIDATION_GRACE_MS) {
        return null;
      }
      return cached.principal;
    } catch (error) {
      this.warn('read', error);
      return null;
    }
  }

  /** `loadedAt` must be captured before the database rows were read. */
  public async set(principal: CachedPrincipal['principal'], loadedAt: number): Promise<void> {
    if (!this.redis || this.ttlSeconds === 0) return;
    try {
      const entry: CachedPrincipal = { cachedAt: loadedAt, principal };
      await this.redis.set(
        this.principalKey(principal.sessionId),
        JSON.stringify(entry),
        'EX',
        this.ttlSeconds,
      );
    } catch (error) {
      this.warn('write', error);
    }
  }

  public invalidateSession(sessionId: string): Promise<void> {
    return this.mark(this.sessionMarkerKey(sessionId));
  }

  public invalidateUser(userId: string): Promise<void> {
    return this.mark(this.userMarkerKey(userId));
  }

  private async mark(key: string): Promise<void> {
    if (!this.redis || this.ttlSeconds === 0) return;
    try {
      await this.redis.set(
        key,
        Date.now().toString(),
        'PX',
        this.ttlSeconds * 1000 + INVALIDATION_GRACE_MS,
      );
    } catch (error) {
      this.warn('invalidate', error);
    }
  }

  private parse(entry: string): CachedPrincipal | null {
    try {
      const value: unknown = JSON.parse(entry);
      if (typeof value !== 'object' || value === null) return null;
      const { cachedAt, principal } = value as Partial<CachedPrincipal>;
      if (
        typeof cachedAt !== 'number' ||
        typeof principal?.userId !== 'string' ||
        typeof principal.sessionId !== 'string' ||
        typeof principal.authVersion !== 'number' ||
        !Array.isArray(principal.roleKeys) ||
        !Array.isArray(principal.permissions)
      ) {
        return null;
      }
      return { cachedAt, principal };
    } catch {
      return null;
    }
  }

  private warn(operation: string, error: unknown): void {
    this.logger.warn(
      { operation, reason: error instanceof Error ? error.message : 'unknown' },
      'Principal cache unavailable; using the database',
    );
  }

  private principalKey(sessionId: string): string {
    return `auth:principal:${sessionId}`;
  }

  private sessionMarkerKey(sessionId: string): string {
    return `auth:principal-stale:session:${sessionId}`;
  }

  private userMarkerKey(userId: string): string {
    return `auth:principal-stale:user:${userId}`;
  }
}
