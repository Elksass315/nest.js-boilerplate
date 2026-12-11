import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import { REDIS_CLIENT } from '@/redis/redis.constants';

import { PrincipalCacheService } from './principal-cache.service';

describe(PrincipalCacheService.name, () => {
  const redis = { mget: jest.fn(), set: jest.fn() };
  const principal = {
    userId: 'user-1',
    sessionId: 'session-1',
    authVersion: 2,
    roleKeys: ['user' as const],
    permissions: ['users.read' as const],
  };

  async function create(ttlSeconds: number, withRedis = true): Promise<PrincipalCacheService> {
    const module = await Test.createTestingModule({
      providers: [
        PrincipalCacheService,
        { provide: ConfigService, useValue: { getOrThrow: (): number => ttlSeconds } },
        ...(withRedis ? [{ provide: REDIS_CLIENT, useValue: redis }] : []),
      ],
    }).compile();
    return module.get(PrincipalCacheService);
  }

  afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it('stores an entry with the configured expiry and reads it back', async () => {
    const cache = await create(60);
    await cache.set(principal, 1000);
    expect(redis.set).toHaveBeenCalledWith(
      'auth:principal:session-1',
      JSON.stringify({ cachedAt: 1000, principal }),
      'EX',
      60,
    );

    redis.mget.mockResolvedValue([JSON.stringify({ cachedAt: 1000, principal }), null, null]);
    await expect(cache.get('session-1', 'user-1')).resolves.toEqual(principal);
    expect(redis.mget).toHaveBeenCalledWith(
      'auth:principal:session-1',
      'auth:principal-stale:session:session-1',
      'auth:principal-stale:user:user-1',
    );
  });

  it('ignores entries written before or shortly after a session or user invalidation', async () => {
    const cache = await create(60);
    const entry = JSON.stringify({ cachedAt: 10_000, principal });

    redis.mget.mockResolvedValue([entry, '12000', null]);
    await expect(cache.get('session-1', 'user-1')).resolves.toBeNull();

    redis.mget.mockResolvedValue([entry, null, '6000']);
    await expect(cache.get('session-1', 'user-1')).resolves.toBeNull();

    redis.mget.mockResolvedValue([entry, null, '4999']);
    await expect(cache.get('session-1', 'user-1')).resolves.toEqual(principal);
  });

  it('writes invalidation markers that outlive every cached entry', async () => {
    jest.useFakeTimers().setSystemTime(50_000);
    const cache = await create(60);
    await cache.invalidateSession('session-1');
    await cache.invalidateUser('user-1');
    expect(redis.set).toHaveBeenCalledWith(
      'auth:principal-stale:session:session-1',
      '50000',
      'PX',
      65_000,
    );
    expect(redis.set).toHaveBeenCalledWith(
      'auth:principal-stale:user:user-1',
      '50000',
      'PX',
      65_000,
    );
  });

  it('treats missing, malformed, and unreadable entries as a miss', async () => {
    const cache = await create(60);
    redis.mget.mockResolvedValue([null, null, null]);
    await expect(cache.get('session-1', 'user-1')).resolves.toBeNull();

    redis.mget.mockResolvedValue(['not-json', null, null]);
    await expect(cache.get('session-1', 'user-1')).resolves.toBeNull();

    redis.mget.mockResolvedValue(['{"cachedAt":1,"principal":{"userId":1}}', null, null]);
    await expect(cache.get('session-1', 'user-1')).resolves.toBeNull();

    redis.mget.mockResolvedValue(['null', null, null]);
    await expect(cache.get('session-1', 'user-1')).resolves.toBeNull();
  });

  it('falls back silently when Redis fails', async () => {
    const cache = await create(60);
    redis.mget.mockRejectedValue(new Error('down'));
    redis.set.mockRejectedValue('down');
    await expect(cache.get('session-1', 'user-1')).resolves.toBeNull();
    await expect(cache.set(principal, 1)).resolves.toBeUndefined();
    await expect(cache.invalidateUser('user-1')).resolves.toBeUndefined();
  });

  it('does nothing when disabled or when no Redis client is registered', async () => {
    for (const cache of [await create(0), await create(60, false)]) {
      await expect(cache.get('session-1', 'user-1')).resolves.toBeNull();
      await cache.set(principal, 1);
      await cache.invalidateSession('session-1');
    }
    expect(redis.mget).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });
});
