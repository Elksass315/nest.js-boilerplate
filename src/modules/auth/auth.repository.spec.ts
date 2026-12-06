import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { DataSource, EntityManager, Repository } from 'typeorm';

import { PrincipalCacheService } from '@/modules/authorization';

import { AuthRepository } from './auth.repository';
import { AuthActionTokenEntity } from './entities/auth-action-token.entity';
import { AuthEmailVerificationCodeEntity } from './entities/auth-email-verification-code.entity';
import { AuthRecoveryCodeEntity } from './entities/auth-recovery-code.entity';
import { AuthRefreshTokenEntity } from './entities/auth-refresh-token.entity';
import { AuthSessionEntity } from './entities/auth-session.entity';
import { AuthTwoStepChallengeEntity } from './entities/auth-two-step-challenge.entity';

describe(AuthRepository.name, () => {
  const session = Object.assign(new AuthSessionEntity(), {
    id: 'b8f10c56-5e3c-42ee-8436-7994b9691ced',
    userId: '7b3f8ed4-73ef-4afe-8703-b10dd32f3820',
    authVersion: 1,
    lastUsedAt: new Date(),
    expiresAt: new Date('2099-01-01T00:00:00.000Z'),
    revokedAt: null,
    revokeReason: null,
  });
  const invalidateSession = jest.fn();
  const principals = { invalidateSession } as unknown as PrincipalCacheService;
  const sessions = {
    findOneBy: jest.fn().mockResolvedValue(session),
    findAndCount: jest.fn().mockResolvedValue([[session], 1]),
  } as unknown as jest.Mocked<Repository<AuthSessionEntity>>;
  const sessionStore = {
    create: jest.fn((value: object) =>
      Object.assign(new AuthSessionEntity(), value, { id: session.id }),
    ),
    save: jest.fn((value: AuthSessionEntity) => Promise.resolve(value)),
    findOne: jest.fn().mockResolvedValue(session),
    find: jest.fn().mockResolvedValue([session]),
    findBy: jest.fn().mockResolvedValue([session]),
  };
  const refreshStore = {
    create: jest.fn((value: object) => Object.assign(new AuthRefreshTokenEntity(), value)),
    save: jest.fn((value: AuthRefreshTokenEntity) => Promise.resolve(value)),
    findOne: jest.fn(),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const actionQuery = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue(undefined),
  };
  const actionStore = {
    create: jest.fn((value: object) => Object.assign(new AuthActionTokenEntity(), value)),
    save: jest.fn((value: AuthActionTokenEntity) => Promise.resolve(value)),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(() => actionQuery),
  };
  const challengeStore = {
    create: jest.fn((value: object) => Object.assign(new AuthTwoStepChallengeEntity(), value)),
    save: jest.fn((value: AuthTwoStepChallengeEntity) => Promise.resolve(value)),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(() => actionQuery),
  };
  const verificationStore = {
    create: jest.fn((value: object) => Object.assign(new AuthEmailVerificationCodeEntity(), value)),
    save: jest.fn((value: AuthEmailVerificationCodeEntity) => Promise.resolve(value)),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(() => actionQuery),
  };
  const recoveryStore = {
    create: jest.fn((value: object) => Object.assign(new AuthRecoveryCodeEntity(), value)),
    save: jest.fn((value: AuthRecoveryCodeEntity) => Promise.resolve(value)),
    find: jest.fn(),
    delete: jest.fn(),
  };
  const manager = {
    getRepository: jest.fn((entity: unknown) => {
      if (entity === AuthSessionEntity) return sessionStore;
      if (entity === AuthRefreshTokenEntity) return refreshStore;
      if (entity === AuthTwoStepChallengeEntity) return challengeStore;
      if (entity === AuthEmailVerificationCodeEntity) return verificationStore;
      if (entity === AuthRecoveryCodeEntity) return recoveryStore;
      return actionStore;
    }),
    query: jest.fn().mockResolvedValue([]),
  } as unknown as EntityManager;
  let repository: AuthRepository;

  beforeEach(async () => {
    session.revokedAt = null;
    session.revokeReason = null;
    const module = await Test.createTestingModule({
      providers: [
        AuthRepository,
        { provide: getRepositoryToken(AuthSessionEntity), useValue: sessions },
        { provide: PrincipalCacheService, useValue: principals },
      ],
    }).compile();
    repository = module.get(AuthRepository);
  });

  afterEach(() => jest.clearAllMocks());

  it('creates a session and its first hashed refresh token', async () => {
    await repository.lockUserSessions(manager, session.userId);
    await repository.createSession(manager, session.userId, 1, session.expiresAt, 'h'.repeat(64));
    expect(sessionStore.save).toHaveBeenCalled();
    expect(manager.query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `auth:sessions:${session.userId}`,
    ]);
    expect(refreshStore.save).toHaveBeenCalledWith(
      expect.objectContaining({ tokenHash: 'h'.repeat(64), status: 'active' }),
    );
  });

  it('cleans expired authentication state in bounded batches', async () => {
    const cleanupManager = {
      query: jest.fn().mockResolvedValue({ rowCount: 1 }),
    } as unknown as EntityManager;
    const dataSource = {
      transaction: jest.fn(async (callback: (value: EntityManager) => Promise<number>) =>
        callback(cleanupManager),
      ),
    } as unknown as DataSource;
    const tokenBefore = new Date('2026-01-01');
    const sessionBefore = new Date('2025-12-01');
    await expect(
      new AuthRepository(sessions, principals, dataSource).cleanupOperationalData(
        tokenBefore,
        sessionBefore,
        10,
      ),
    ).resolves.toBe(6);
    expect(cleanupManager.query).toHaveBeenCalledTimes(6);
    expect(cleanupManager.query).toHaveBeenLastCalledWith(
      expect.stringContaining('auth_sessions'),
      [sessionBefore, 10],
    );
  });

  it('treats an adapter response without rowCount as an empty batch', async () => {
    const cleanupManager = {
      query: jest.fn().mockResolvedValue(undefined),
    } as unknown as EntityManager;
    const dataSource = {
      transaction: jest.fn(async (callback: (value: EntityManager) => Promise<number>) =>
        callback(cleanupManager),
      ),
    } as unknown as DataSource;
    await expect(
      new AuthRepository(sessions, principals, dataSource).cleanupOperationalData(
        new Date(),
        new Date(),
        1,
      ),
    ).resolves.toBe(0);
  });

  it('locks tokens and sessions and reads live or paginated sessions', async () => {
    refreshStore.findOne.mockResolvedValue({ tokenHash: 'h'.repeat(64) });
    actionStore.findOne.mockResolvedValue({ tokenHash: 'a'.repeat(64) });
    await repository.findRefreshForUpdate(manager, 'h'.repeat(64));
    await repository.findSessionForUpdate(manager, session.id);
    await repository.findActionTokenForUpdate(manager, 'a'.repeat(64), 'password_reset');
    await repository.findActiveSession(session.id);
    await repository.findPage(session.userId, 2, 10);
    expect(sessions.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10, take: 10 }),
    );
  });

  it('rotates and revokes refresh-token state', async () => {
    const refresh = Object.assign(new AuthRefreshTokenEntity(), {
      sessionId: session.id,
      status: 'active' as const,
    });
    await repository.rotateRefresh(manager, refresh, 'n'.repeat(64), session.expiresAt);
    expect(refresh.status).toBe('rotated');

    await repository.revokeSession(manager, session, 'logout');
    expect(session.revokeReason).toBe('logout');
    expect(refreshStore.update).toHaveBeenCalled();
    expect(invalidateSession).toHaveBeenCalledWith(session.id);
  });

  it('revokes all except an explicitly retained session and enforces LRU limits', async () => {
    const retained = Object.assign(new AuthSessionEntity(), session, { id: 'retained' });
    const oldest = Object.assign(new AuthSessionEntity(), session, { id: 'oldest' });
    sessionStore.findBy.mockResolvedValue([retained, oldest]);
    sessionStore.find.mockResolvedValue([oldest, retained]);

    await repository.revokeAllForUser(manager, session.userId, 'password_changed', 'retained');
    await repository.enforceSessionLimit(manager, session.userId, 2);

    expect(sessionStore.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'oldest', revokedAt: expect.any(Date) }),
    );
  });

  it('invalidates prior action tokens and consumes the replacement', async () => {
    await repository.issueActionToken(
      manager,
      session.userId,
      'password_reset',
      'a'.repeat(64),
      session.expiresAt,
    );
    expect(actionQuery.execute).toHaveBeenCalled();

    const action = Object.assign(new AuthActionTokenEntity(), { consumedAt: null });
    await repository.consumeActionToken(manager, action);
    expect(action.consumedAt).toBeInstanceOf(Date);
    expect(actionStore.save).toHaveBeenCalledWith(action);
  });

  it('replaces and locks hashed email verification codes per registration attempt', async () => {
    const registrationTokenHash = 'r'.repeat(64);
    const verification = Object.assign(new AuthEmailVerificationCodeEntity(), {
      userId: session.userId,
      registrationTokenHash,
      fullName: 'Amina Hassan',
      passwordHash: '$argon2id$password',
      codeHash: '$argon2id$code',
      attempts: 0,
      consumedAt: null,
      expiresAt: session.expiresAt,
    });
    verificationStore.findOne.mockResolvedValue(verification);

    await repository.issueEmailVerificationCode(manager, {
      userId: session.userId,
      registrationTokenHash,
      fullName: 'Amina Hassan',
      passwordHash: '$argon2id$password',
      codeHash: verification.codeHash,
      expiresAt: session.expiresAt,
    });
    await repository.findEmailVerificationCodeForUpdate(manager, registrationTokenHash);
    verification.attempts = 1;
    await repository.saveEmailVerificationCode(manager, verification);

    expect(actionQuery.where).toHaveBeenCalledWith(
      'registration_token_hash = :tokenHash AND consumed_at IS NULL',
      { tokenHash: registrationTokenHash },
    );
    expect(verificationStore.create).toHaveBeenCalledWith(
      expect.objectContaining({
        registrationTokenHash,
        passwordHash: '$argon2id$password',
        attempts: 0,
        consumedAt: null,
      }),
    );
    expect(verificationStore.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ registrationTokenHash }),
        lock: { mode: 'pessimistic_write' },
      }),
    );
    expect(verificationStore.save).toHaveBeenCalledWith(
      expect.objectContaining({ codeHash: '$argon2id$code', attempts: 1 }),
    );
  });

  it('finds the latest attempt row and consumes every live code for an account', async () => {
    await repository.findLatestEmailVerificationCodeForUpdate(manager, 'r'.repeat(64));
    await repository.consumeEmailVerificationCodesForUser(manager, session.userId);

    expect(verificationStore.findOne).toHaveBeenCalledWith({
      where: { registrationTokenHash: 'r'.repeat(64) },
      order: { createdAt: 'DESC' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(actionQuery.where).toHaveBeenCalledWith('user_id = :userId AND consumed_at IS NULL', {
      userId: session.userId,
    });
    expect(actionQuery.execute).toHaveBeenCalled();
  });

  it('does not mutate an already revoked session', async () => {
    const revoked = Object.assign(new AuthSessionEntity(), session, { revokedAt: new Date() });
    await repository.revokeSession(manager, revoked, 'logout');
    expect(sessionStore.save).not.toHaveBeenCalled();
  });

  it('replaces challenges and stores only hashed recovery codes', async () => {
    await repository.issueTwoStepChallenge(
      manager,
      session.userId,
      'enable',
      't'.repeat(64),
      '$argon2id$code',
      session.expiresAt,
    );
    expect(actionQuery.execute).toHaveBeenCalled();
    expect(challengeStore.save).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: 'enable', tokenHash: 't'.repeat(64) }),
    );

    await repository.replaceRecoveryCodes(manager, session.userId, [
      '$argon2id$recovery-1',
      '$argon2id$recovery-2',
    ]);
    expect(recoveryStore.delete).toHaveBeenCalledWith({ userId: session.userId });
    expect(recoveryStore.save).toHaveBeenCalledWith([
      expect.objectContaining({ codeHash: '$argon2id$recovery-1' }),
      expect.objectContaining({ codeHash: '$argon2id$recovery-2' }),
    ]);
  });
});
