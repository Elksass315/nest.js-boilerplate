import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';

import { AppException } from '@/core/errors/app.exception';
import { MailService } from '@/modules/mail';
import { UsersService, type UserWithRoles } from '@/modules/users';

import { AuthCryptoService } from './auth-crypto.service';
import { AuthRepository } from './auth.repository';
import { AuthService } from './auth.service';
import type { AuthSessionEntity } from './entities/auth-session.entity';

describe(AuthService.name, () => {
  async function expectErrorCode(promise: Promise<unknown>, code: string): Promise<void> {
    try {
      await promise;
      throw new Error(`Expected ${code}`);
    } catch (error) {
      if (!(error instanceof AppException)) throw error;
      expect(error.getResponse()).toEqual(expect.objectContaining({ code }));
    }
  }

  const user: UserWithRoles = {
    id: '7b3f8ed4-73ef-4afe-8703-b10dd32f3820',
    fullName: 'Amina Hassan',
    email: 'amina@example.com',
    normalizedEmail: 'amina@example.com',
    passwordHash: '$argon2id$example',
    status: 'active',
    emailVerifiedAt: new Date('2026-08-12T10:00:00.000Z'),
    emailTwoStepEnabled: false,
    authVersion: 3,
    failedLoginCount: 0,
    lockedUntil: null,
    createdAt: new Date('2026-08-12T09:00:00.000Z'),
    updatedAt: new Date('2026-08-12T10:00:00.000Z'),
    roles: [],
  };
  const session = {
    id: 'b8f10c56-5e3c-42ee-8436-7994b9691ced',
    userId: user.id,
    authVersion: user.authVersion,
    createdAt: new Date('2026-08-12T10:00:00.000Z'),
    updatedAt: new Date('2026-08-12T10:00:00.000Z'),
    lastUsedAt: new Date('2026-08-12T11:00:00.000Z'),
    expiresAt: new Date('2099-08-26T10:00:00.000Z'),
    revokedAt: null,
    revokeReason: null,
  } as AuthSessionEntity;
  const repository = {
    issueActionToken: jest.fn(),
    findActionTokenForUpdate: jest.fn(),
    consumeActionToken: jest.fn(),
    enforceSessionLimit: jest.fn(),
    lockUserSessions: jest.fn(),
    createSession: jest.fn(),
    findRefreshForUpdate: jest.fn(),
    findSessionForUpdate: jest.fn(),
    revokeSession: jest.fn(),
    saveSession: jest.fn(),
    rotateRefresh: jest.fn(),
    revokeAllForUser: jest.fn(),
    findPage: jest.fn(),
    issueTwoStepChallenge: jest.fn(),
    findTwoStepChallengeForUpdate: jest.fn(),
    saveTwoStepChallenge: jest.fn(),
    replaceRecoveryCodes: jest.fn(),
    findRecoveryCodesForUpdate: jest.fn(),
    consumeRecoveryCode: jest.fn(),
    deleteRecoveryCodes: jest.fn(),
    issueEmailVerificationCode: jest.fn(),
    findEmailVerificationCodeForUpdate: jest.fn(),
    findLatestEmailVerificationCodeForUpdate: jest.fn(),
    saveEmailVerificationCode: jest.fn(),
    consumeEmailVerificationCodesForUser: jest.fn(),
    cleanupOperationalData: jest.fn(),
  };
  const crypto = {
    hashPassword: jest.fn(),
    verifyPassword: jest.fn(),
    verifyDummyPassword: jest.fn(),
    opaqueToken: jest.fn(),
    hashToken: jest.fn(),
    signAccessToken: jest.fn(),
    hashSecret: jest.fn(),
    verifySecret: jest.fn(),
    numericCode: jest.fn(),
    recoveryCodes: jest.fn(),
  };
  const users = {
    findOrCreatePendingUser: jest.fn(),
    findForAuthentication: jest.fn(),
    findByIdForAuthentication: jest.fn(),
    completePendingRegistration: jest.fn(),
    recordFailedLogin: jest.fn(),
    recordSuccessfulLogin: jest.fn(),
    changePassword: jest.fn(),
    setEmailTwoStep: jest.fn(),
    auditRecoveryCodesRegenerated: jest.fn(),
    getSelf: jest.fn(),
  };
  const mail = {
    sendEmailVerification: jest.fn(),
    sendPasswordReset: jest.fn(),
    sendTwoStepCode: jest.fn(),
    sendNewSession: jest.fn(),
    sendForcedSessionRevocation: jest.fn(),
    sendPasswordChanged: jest.fn(),
    sendTwoStepChanged: jest.fn(),
  };
  const dataSource = {
    transaction: jest.fn(async (work: (manager: object) => Promise<unknown>) => work({})),
  };
  let service: AuthService;

  beforeEach(async () => {
    const values: Record<string, number | string> = {
      'auth.accessTokenTtlSeconds': 900,
      'auth.sessionTtlSeconds': 1_209_600,
      'auth.verificationCodeTtlSeconds': 600,
      'auth.verificationCodeMaxAttempts': 5,
      'auth.passwordResetTokenTtlSeconds': 1_800,
      'auth.maxActiveSessions': 5,
      'auth.maxFailedLoginAttempts': 5,
      'auth.loginLockSeconds': 900,
      'auth.twoStepCodeTtlSeconds': 300,
      'auth.twoStepMaxAttempts': 5,
      'auth.recoveryCodeCount': 10,
      'auth.adminTwoStepMode': 'forced',
    };
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: AuthRepository, useValue: repository },
        { provide: AuthCryptoService, useValue: crypto },
        { provide: UsersService, useValue: users },
        { provide: MailService, useValue: mail },
        {
          provide: ConfigService,
          useValue: { getOrThrow: (key: string): number | string => values[key] ?? 0 },
        },
        { provide: getDataSourceToken(), useValue: dataSource },
      ],
    }).compile();
    service = module.get(AuthService);
    crypto.hashPassword.mockResolvedValue('$argon2id$hashed');
    crypto.opaqueToken.mockReturnValue({ raw: 'r'.repeat(43), hash: 'h'.repeat(64) });
    crypto.hashToken.mockReturnValue('h'.repeat(64));
    crypto.signAccessToken.mockResolvedValue('access-token');
    crypto.verifyPassword.mockResolvedValue(true);
    crypto.hashSecret.mockResolvedValue('$argon2id$secret');
    crypto.verifySecret.mockResolvedValue(true);
    crypto.numericCode.mockReturnValue('482913');
    crypto.recoveryCodes.mockReturnValue(['7F3A-91BC-2D44-8E10']);
    users.findOrCreatePendingUser.mockResolvedValue(user);
    users.recordSuccessfulLogin.mockResolvedValue(user);
    users.findByIdForAuthentication.mockResolvedValue(user);
    users.getSelf.mockResolvedValue({
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
      emailTwoStepEnabled: user.emailTwoStepEnabled,
      emailTwoStepRequired: false,
      roles: [],
      avatar: null,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    });
    repository.createSession.mockResolvedValue(session);
  });

  it('delegates operational credential cleanup to the owning repository', async () => {
    repository.cleanupOperationalData.mockResolvedValue(4);
    const tokenBefore = new Date('2026-01-01');
    const sessionBefore = new Date('2025-12-01');
    await expect(service.cleanupOperationalData(tokenBefore, sessionBefore, 10)).resolves.toBe(4);
    expect(repository.cleanupOperationalData).toHaveBeenCalledWith(tokenBefore, sessionBefore, 10);
  });

  afterEach(() => jest.clearAllMocks());

  const registrationToken = 'r'.repeat(43);
  const attemptRow = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    userId: user.id,
    registrationTokenHash: 'h'.repeat(64),
    fullName: 'Amina Hassan',
    passwordHash: '$argon2id$hashed',
    codeHash: '$argon2id$secret',
    attempts: 0,
    consumedAt: null,
    expiresAt: new Date('2099-01-01T00:00:00.000Z'),
    ...overrides,
  });

  it('registers a normalized pending user and queues branded verification mail', async () => {
    const result = await service.register(' Amina Hassan ', ' AMINA@Example.com ', 'long-password');

    expect(users.findOrCreatePendingUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'amina@example.com', normalizedEmail: 'amina@example.com' }),
      expect.anything(),
    );
    expect(repository.issueEmailVerificationCode).toHaveBeenCalledWith(expect.anything(), {
      userId: user.id,
      registrationTokenHash: 'h'.repeat(64),
      fullName: 'Amina Hassan',
      passwordHash: '$argon2id$hashed',
      codeHash: '$argon2id$secret',
      expiresAt: expect.any(Date),
    });
    expect(mail.sendEmailVerification).toHaveBeenCalledWith(
      expect.objectContaining({
        email: user.email,
        fullName: 'Amina Hassan',
        code: '482913',
        expiresInSeconds: 600,
      }),
      expect.anything(),
    );
    expect(result).toEqual({
      registrationId: user.id,
      registrationToken,
      verificationExpiresIn: 600,
      message: 'Registration accepted; enter the code sent to your email',
    });
  });

  it('hashes an account password through the configured Argon2id crypto service', async () => {
    await expect(service.hashAccountPassword('strong-password')).resolves.toBe('$argon2id$hashed');
    expect(crypto.hashPassword).toHaveBeenCalledWith('strong-password');
  });

  it('keeps verification resend enumeration-safe', async () => {
    users.findByIdForAuthentication.mockResolvedValue(null);
    await expect(service.resendVerification(user.id, registrationToken)).resolves.toEqual({
      verificationExpiresIn: 600,
      message: 'If the registration is eligible, a verification code will be sent',
    });
    expect(mail.sendEmailVerification).not.toHaveBeenCalled();
  });

  it('commits a replacement verification code and durable mail request on resend', async () => {
    users.findByIdForAuthentication.mockResolvedValue({
      ...user,
      status: 'pending_verification',
      emailVerifiedAt: null,
    });
    repository.findLatestEmailVerificationCodeForUpdate.mockResolvedValue(
      attemptRow({ consumedAt: new Date('2026-08-12T10:00:00.000Z'), attempts: 5 }),
    );

    await service.resendVerification(user.id, registrationToken);

    expect(crypto.hashToken).toHaveBeenCalledWith(registrationToken);
    expect(repository.findLatestEmailVerificationCodeForUpdate).toHaveBeenCalledWith(
      expect.anything(),
      'h'.repeat(64),
    );
    expect(repository.issueEmailVerificationCode).toHaveBeenCalledWith(expect.anything(), {
      userId: user.id,
      registrationTokenHash: 'h'.repeat(64),
      fullName: 'Amina Hassan',
      passwordHash: '$argon2id$hashed',
      codeHash: '$argon2id$secret',
      expiresAt: expect.any(Date),
    });
    expect(mail.sendEmailVerification).toHaveBeenCalledWith(
      expect.objectContaining({ email: user.email, code: '482913' }),
      expect.anything(),
    );
  });

  it('sends nothing on resend when the token belongs to no attempt of the account', async () => {
    users.findByIdForAuthentication.mockResolvedValue({
      ...user,
      status: 'pending_verification',
      emailVerifiedAt: null,
    });
    repository.findLatestEmailVerificationCodeForUpdate.mockResolvedValueOnce(null);
    await service.resendVerification(user.id, registrationToken);
    repository.findLatestEmailVerificationCodeForUpdate.mockResolvedValueOnce(
      attemptRow({ userId: '5d2b3c1a-8e4f-4b6a-9c7d-1e2f3a4b5c6d' }),
    );
    await service.resendVerification(user.id, registrationToken);
    repository.findLatestEmailVerificationCodeForUpdate.mockResolvedValueOnce(
      attemptRow({ registrationTokenHash: null, fullName: null, passwordHash: null }),
    );
    await expect(service.resendVerification(user.id, registrationToken)).resolves.toEqual({
      verificationExpiresIn: 600,
      message: 'If the registration is eligible, a verification code will be sent',
    });

    expect(repository.issueEmailVerificationCode).not.toHaveBeenCalled();
    expect(mail.sendEmailVerification).not.toHaveBeenCalled();
  });

  it('consumes a valid verification code and activates the account atomically', async () => {
    repository.findEmailVerificationCodeForUpdate.mockResolvedValue(attemptRow());
    users.completePendingRegistration.mockResolvedValue(true);

    await expect(service.verifyEmail(user.id, registrationToken, '482913')).resolves.toEqual({
      message: 'Email address verified',
    });
    expect(repository.findEmailVerificationCodeForUpdate).toHaveBeenCalledWith(
      expect.anything(),
      'h'.repeat(64),
    );
    expect(users.completePendingRegistration).toHaveBeenCalledWith(
      user.id,
      { fullName: 'Amina Hassan', passwordHash: '$argon2id$hashed' },
      expect.anything(),
    );
    expect(repository.saveEmailVerificationCode).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ consumedAt: expect.any(Date) }),
    );
    expect(repository.consumeEmailVerificationCodesForUser).toHaveBeenCalledWith(
      expect.anything(),
      user.id,
    );
  });

  it('rejects a correct code once the account is no longer pending', async () => {
    const verification = attemptRow();
    repository.findEmailVerificationCodeForUpdate.mockResolvedValue(verification);
    users.completePendingRegistration.mockResolvedValue(false);

    await expectErrorCode(
      service.verifyEmail(user.id, registrationToken, '482913'),
      'INVALID_OR_EXPIRED_VERIFICATION_CODE',
    );
    expect(verification['consumedAt']).toBeInstanceOf(Date);
    expect(repository.consumeEmailVerificationCodesForUser).not.toHaveBeenCalled();
  });

  it('rejects legacy codes that are not bound to a registration attempt', async () => {
    repository.findEmailVerificationCodeForUpdate.mockResolvedValue(
      attemptRow({ registrationTokenHash: null, fullName: null, passwordHash: null }),
    );

    await expectErrorCode(
      service.verifyEmail(user.id, registrationToken, '482913'),
      'INVALID_OR_EXPIRED_VERIFICATION_CODE',
    );
    expect(crypto.verifySecret).not.toHaveBeenCalled();
    expect(users.completePendingRegistration).not.toHaveBeenCalled();
  });

  it('persists failed verification attempts and invalidates the fifth failure', async () => {
    const verification = attemptRow({ attempts: 4 });
    repository.findEmailVerificationCodeForUpdate.mockResolvedValue(verification);
    crypto.verifySecret.mockResolvedValue(false);

    await expectErrorCode(
      service.verifyEmail(user.id, registrationToken, '000000'),
      'VERIFICATION_ATTEMPTS_EXCEEDED',
    );
    expect(verification).toEqual(
      expect.objectContaining({ attempts: 5, consumedAt: expect.any(Date) }),
    );
    expect(repository.saveEmailVerificationCode).toHaveBeenCalled();
    expect(users.completePendingRegistration).not.toHaveBeenCalled();
  });

  it('rejects unknown or expired verification codes', async () => {
    repository.findEmailVerificationCodeForUpdate.mockResolvedValue(null);
    await expectErrorCode(
      service.verifyEmail(user.id, registrationToken, '482913'),
      'INVALID_OR_EXPIRED_VERIFICATION_CODE',
    );
    repository.findEmailVerificationCodeForUpdate.mockResolvedValue(
      attemptRow({ expiresAt: new Date('2020-01-01T00:00:00.000Z') }),
    );
    await expectErrorCode(
      service.verifyEmail(user.id, registrationToken, '482913'),
      'INVALID_OR_EXPIRED_VERIFICATION_CODE',
    );
    expect(users.completePendingRegistration).not.toHaveBeenCalled();
  });

  it('creates a rotating session after successful login', async () => {
    users.findForAuthentication.mockResolvedValue(user);

    const result = await service.login('AMINA@example.com', 'correct-password');

    expect(repository.enforceSessionLimit).toHaveBeenCalledWith(expect.anything(), user.id, 5);
    expect(repository.lockUserSessions).toHaveBeenCalledWith(expect.anything(), user.id);
    expect(result).toEqual({
      accessToken: 'access-token',
      refreshToken: 'r'.repeat(43),
      tokenType: 'Bearer',
      expiresIn: 900,
      user: expect.objectContaining({ id: user.id, roles: [], permissions: [] }),
    });
  });

  it('issues an emailed challenge instead of a session when two-step is enabled', async () => {
    const protectedUser = { ...user, emailTwoStepEnabled: true };
    users.findForAuthentication.mockResolvedValue(protectedUser);
    users.recordSuccessfulLogin.mockResolvedValue(protectedUser);

    const result = await service.login(user.email, 'correct-password');

    expect(result).toEqual({
      requiresTwoStep: true,
      challengeToken: 'r'.repeat(43),
      expiresIn: 300,
    });
    expect(repository.issueTwoStepChallenge).toHaveBeenCalledWith(
      expect.anything(),
      user.id,
      'login',
      'h'.repeat(64),
      '$argon2id$secret',
      expect.any(Date),
    );
    expect(mail.sendTwoStepCode).toHaveBeenCalledWith(
      expect.objectContaining({ code: '482913', purpose: 'login' }),
      expect.anything(),
    );
    expect(repository.createSession).not.toHaveBeenCalled();
  });

  it('requires a login challenge for an admin without voluntary enrollment', async () => {
    const protectedUser = {
      ...user,
      emailTwoStepEnabled: false,
      roles: [
        {
          id: 'role-admin',
          key: 'admin' as const,
          name: 'Administrator',
          description: 'Administrator',
          permissions: [],
        },
      ],
    };
    users.findForAuthentication.mockResolvedValue(protectedUser);
    users.recordSuccessfulLogin.mockResolvedValue(protectedUser);

    await expect(service.login(user.email, 'correct-password')).resolves.toEqual(
      expect.objectContaining({ requiresTwoStep: true }),
    );
    expect(repository.createSession).not.toHaveBeenCalled();
  });

  it('consumes a valid email challenge and creates the protected session', async () => {
    const protectedUser = { ...user, emailTwoStepEnabled: true };
    users.findByIdForAuthentication.mockResolvedValue(protectedUser);
    repository.findTwoStepChallengeForUpdate.mockResolvedValue({
      userId: user.id,
      purpose: 'login',
      codeHash: '$argon2id$secret',
      attempts: 0,
      consumedAt: null,
      expiresAt: new Date('2099-01-01T00:00:00.000Z'),
    });

    const result = await service.completeLoginTwoStep('c'.repeat(43), {
      method: 'email_code',
      code: '482913',
    });

    expect(result.accessToken).toBe('access-token');
    expect(repository.saveTwoStepChallenge).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ consumedAt: expect.any(Date) }),
    );
    expect(mail.sendNewSession).toHaveBeenCalled();
  });

  it('accepts a login challenge required by role policy without enrollment', async () => {
    const protectedUser = {
      ...user,
      emailTwoStepEnabled: false,
      roles: [
        {
          id: 'role-admin',
          key: 'admin' as const,
          name: 'Administrator',
          description: 'Administrator',
          permissions: [],
        },
      ],
    };
    users.findByIdForAuthentication.mockResolvedValue(protectedUser);
    repository.findTwoStepChallengeForUpdate.mockResolvedValue({
      userId: user.id,
      purpose: 'login',
      codeHash: '$argon2id$secret',
      attempts: 0,
      consumedAt: null,
      expiresAt: new Date('2099-01-01T00:00:00.000Z'),
    });

    await expect(
      service.completeLoginTwoStep('c'.repeat(43), {
        method: 'email_code',
        code: '482913',
      }),
    ).resolves.toEqual(expect.objectContaining({ accessToken: 'access-token' }));
  });

  it('keeps the stable disable conflict for an enrolled administrator', async () => {
    users.findByIdForAuthentication.mockResolvedValue({
      ...user,
      emailTwoStepEnabled: true,
      roles: [
        {
          id: 'role-admin',
          key: 'admin',
          name: 'Administrator',
          description: 'Administrator',
          permissions: [],
        },
      ],
    });

    await expectErrorCode(
      service.requestTwoStepChange(user.id, 'correct-password', 'disable'),
      'TWO_STEP_REQUIRED_FOR_ADMIN_ROLE',
    );
  });

  it('persists failed two-step attempts before returning a stable error', async () => {
    const challenge = {
      userId: user.id,
      purpose: 'login',
      codeHash: '$argon2id$secret',
      attempts: 0,
      consumedAt: null,
      expiresAt: new Date('2099-01-01T00:00:00.000Z'),
    };
    repository.findTwoStepChallengeForUpdate.mockResolvedValue(challenge);
    crypto.verifySecret.mockResolvedValue(false);

    await expectErrorCode(
      service.completeLoginTwoStep('c'.repeat(43), {
        method: 'email_code',
        code: '000000',
      }),
      'INVALID_TWO_STEP_CODE',
    );

    expect(challenge.attempts).toBe(1);
    expect(repository.saveTwoStepChallenge).toHaveBeenCalled();
  });

  it('enables two-step, replaces recovery codes, and revokes existing sessions', async () => {
    repository.findTwoStepChallengeForUpdate.mockResolvedValue({
      userId: user.id,
      purpose: 'enable',
      codeHash: '$argon2id$secret',
      attempts: 0,
      consumedAt: null,
      expiresAt: new Date('2099-01-01T00:00:00.000Z'),
    });
    users.setEmailTwoStep.mockResolvedValue({ ...user, emailTwoStepEnabled: true });

    const result = await service.enableTwoStep(user.id, 'c'.repeat(43), '482913');

    expect(result.recoveryCodes).toEqual(['7F3A-91BC-2D44-8E10']);
    expect(repository.replaceRecoveryCodes).toHaveBeenCalledWith(expect.anything(), user.id, [
      '$argon2id$secret',
    ]);
    expect(users.setEmailTwoStep).toHaveBeenCalledWith(user.id, true);
    expect(repository.revokeAllForUser).toHaveBeenCalled();
    expect(mail.sendTwoStepChanged).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true }),
    );
  });

  it('uses a dummy verification for unknown credentials', async () => {
    users.findForAuthentication.mockResolvedValue(null);
    await expectErrorCode(service.login('missing@example.com', 'wrong'), 'INVALID_CREDENTIALS');
    expect(crypto.verifyDummyPassword).toHaveBeenCalledWith('wrong');
  });

  it('records a failed password attempt', async () => {
    users.findForAuthentication.mockResolvedValue(user);
    crypto.verifyPassword.mockResolvedValue(false);
    await expect(service.login(user.email, 'wrong')).rejects.toBeInstanceOf(AppException);
    expect(users.recordFailedLogin).toHaveBeenCalledWith(user.id, 5, 900);
  });

  it('keeps locked-account responses enumeration-safe for an invalid password', async () => {
    users.findForAuthentication.mockResolvedValue({
      ...user,
      lockedUntil: new Date(Date.now() + 60_000),
    });
    crypto.verifyPassword.mockResolvedValue(false);

    await expectErrorCode(service.login(user.email, 'wrong'), 'INVALID_CREDENTIALS');

    expect(users.recordFailedLogin).toHaveBeenCalledWith(user.id, 5, 900);
  });

  it('rejects a correct password while the account is locked and audits the attempt', async () => {
    users.findForAuthentication.mockResolvedValue({
      ...user,
      lockedUntil: new Date(Date.now() + 60_000),
    });
    crypto.verifyPassword.mockResolvedValue(true);

    await expectErrorCode(service.login(user.email, 'correct'), 'INVALID_CREDENTIALS');

    expect(crypto.verifyPassword).toHaveBeenCalled();
    expect(users.recordFailedLogin).toHaveBeenCalledWith(user.id, 5, 900);
    expect(users.recordSuccessfulLogin).not.toHaveBeenCalled();
  });

  it('authenticates and resets counters once the lock has expired', async () => {
    users.findForAuthentication.mockResolvedValue({
      ...user,
      failedLoginCount: 5,
      lockedUntil: new Date(Date.now() - 1_000),
    });
    crypto.verifyPassword.mockResolvedValue(true);

    await expect(service.login(user.email, 'correct')).resolves.toEqual(
      expect.objectContaining({ accessToken: 'access-token' }),
    );

    expect(users.recordFailedLogin).not.toHaveBeenCalled();
    expect(users.recordSuccessfulLogin).toHaveBeenCalledWith(user.id);
  });

  it('revokes a session when a rotated refresh token is reused', async () => {
    repository.findRefreshForUpdate.mockResolvedValue({
      sessionId: session.id,
      status: 'rotated',
    });
    repository.findSessionForUpdate.mockResolvedValue(session);

    await expectErrorCode(service.refresh('old-refresh'), 'REFRESH_TOKEN_REUSED');
    expect(repository.revokeSession).toHaveBeenCalledWith(
      expect.anything(),
      session,
      'refresh_reuse',
    );
  });

  it('rotates an active refresh token', async () => {
    const refresh = {
      sessionId: session.id,
      status: 'active',
      expiresAt: new Date('2099-01-01T00:00:00.000Z'),
    };
    repository.findRefreshForUpdate.mockResolvedValue(refresh);
    repository.findSessionForUpdate.mockResolvedValue(session);

    const result = await service.refresh('active-refresh');

    expect(repository.rotateRefresh).toHaveBeenCalledWith(
      expect.anything(),
      refresh,
      'h'.repeat(64),
      session.expiresAt,
    );
    expect(result.accessToken).toBe('access-token');
  });

  it('requests and completes a password reset without exposing account existence', async () => {
    users.findForAuthentication.mockResolvedValue(user);
    await service.forgotPassword(user.email);
    expect(mail.sendPasswordReset).toHaveBeenCalled();

    repository.findActionTokenForUpdate.mockResolvedValue({
      userId: user.id,
      consumedAt: null,
      expiresAt: new Date('2099-01-01T00:00:00.000Z'),
    });
    await expect(service.resetPassword('t'.repeat(43), 'new-password')).resolves.toEqual({
      message: 'Password reset completed',
    });
    expect(users.changePassword).toHaveBeenCalledWith(
      user.id,
      '$argon2id$hashed',
      'auth.password.reset',
    );
    expect(repository.revokeAllForUser).toHaveBeenCalled();
  });

  it('changes a password and revokes all sessions', async () => {
    users.findByIdForAuthentication.mockResolvedValue(user);
    await service.changePassword(user.id, 'current', 'next-password');
    expect(users.changePassword).toHaveBeenCalledWith(
      user.id,
      '$argon2id$hashed',
      'auth.password.changed',
    );
    expect(repository.revokeAllForUser).toHaveBeenCalled();
  });

  it('returns an explicit offset page and protects session ownership', async () => {
    repository.findPage.mockResolvedValue([[session], 1]);
    const page = await service.listSessions(user.id, 1, 20);
    expect(page.items[0]).toEqual(expect.objectContaining({ id: session.id, revokedAt: null }));

    repository.findSessionForUpdate.mockResolvedValue(session);
    await service.revokeOwnedSession(user.id, session.id);
    expect(repository.revokeSession).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: session.id }),
      'user_requested',
    );

    repository.findSessionForUpdate.mockResolvedValue(null);
    await expectErrorCode(service.revokeOwnedSession(user.id, session.id), 'SESSION_NOT_FOUND');
  });
});

describe('AuthService pending-registration takeover resistance', () => {
  interface StoredAttempt {
    userId: string;
    registrationTokenHash: string;
    fullName: string;
    passwordHash: string;
    codeHash: string;
    attempts: number;
    expiresAt: Date;
    consumedAt: Date | null;
    sequence: number;
  }
  interface IssueInput {
    userId: string;
    registrationTokenHash: string;
    fullName: string;
    passwordHash: string;
    codeHash: string;
    expiresAt: Date;
  }
  interface PendingInput {
    fullName: string;
    email: string;
    normalizedEmail: string;
    passwordHash: string;
  }

  const accountId = '0b0c6f4e-2a43-4a5e-9d4e-6f2f0f8c1a11';
  let attempts: StoredAttempt[];
  let account: UserWithRoles | null;
  let sentCodes: string[];
  let tokenSequence: number;
  let codeSequence: number;
  let service: AuthService;

  const latest = (rows: StoredAttempt[]): StoredAttempt | null =>
    rows.reduce<StoredAttempt | null>(
      (current, row) => (current === null || row.sequence > current.sequence ? row : current),
      null,
    );
  const repository = {
    issueEmailVerificationCode: jest.fn((_manager: unknown, input: IssueInput) => {
      for (const row of attempts) {
        if (row.registrationTokenHash === input.registrationTokenHash && !row.consumedAt) {
          row.consumedAt = new Date();
        }
      }
      attempts.push({ ...input, attempts: 0, consumedAt: null, sequence: attempts.length });
      return Promise.resolve();
    }),
    findEmailVerificationCodeForUpdate: jest.fn((_manager: unknown, tokenHash: string) =>
      Promise.resolve(
        latest(
          attempts.filter((row) => row.registrationTokenHash === tokenHash && !row.consumedAt),
        ),
      ),
    ),
    findLatestEmailVerificationCodeForUpdate: jest.fn((_manager: unknown, tokenHash: string) =>
      Promise.resolve(latest(attempts.filter((row) => row.registrationTokenHash === tokenHash))),
    ),
    saveEmailVerificationCode: jest.fn(() => Promise.resolve()),
    consumeEmailVerificationCodesForUser: jest.fn((_manager: unknown, userId: string) => {
      for (const row of attempts) {
        if (row.userId === userId && !row.consumedAt) row.consumedAt = new Date();
      }
      return Promise.resolve();
    }),
  };
  const users = {
    findOrCreatePendingUser: jest.fn((input: PendingInput) => {
      if (account && account.status !== 'pending_verification') {
        return Promise.reject(new AppException('EMAIL_ALREADY_REGISTERED'));
      }
      account ??= {
        id: accountId,
        fullName: input.fullName,
        email: input.email,
        normalizedEmail: input.normalizedEmail,
        passwordHash: input.passwordHash,
        status: 'pending_verification',
        emailVerifiedAt: null,
        emailTwoStepEnabled: false,
        authVersion: 1,
        failedLoginCount: 0,
        lockedUntil: null,
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
        updatedAt: new Date('2026-12-01T10:00:00.000Z'),
        roles: [],
      };
      return Promise.resolve({ ...account });
    }),
    findByIdForAuthentication: jest.fn((id: string) =>
      Promise.resolve(account?.id === id ? { ...account } : null),
    ),
    completePendingRegistration: jest.fn(
      (userId: string, credentials: { fullName: string; passwordHash: string }) => {
        if (account?.id !== userId || account.status !== 'pending_verification') {
          return Promise.resolve(false);
        }
        account = {
          ...account,
          ...credentials,
          status: 'active',
          emailVerifiedAt: new Date(),
          authVersion: account.authVersion + 1,
        };
        return Promise.resolve(true);
      },
    ),
  };
  const crypto = {
    hashPassword: jest.fn((password: string) => Promise.resolve(`pw:${password}`)),
    opaqueToken: jest.fn(() => {
      tokenSequence += 1;
      const raw = `registration-token-${String(tokenSequence)}`.padEnd(43, 'x');
      return { raw, hash: `sha:${raw}` };
    }),
    hashToken: jest.fn((raw: string) => `sha:${raw}`),
    numericCode: jest.fn(() => {
      codeSequence += 1;
      return String(codeSequence).repeat(6);
    }),
    hashSecret: jest.fn((code: string) => Promise.resolve(`secret:${code}`)),
    verifySecret: jest.fn((hash: string, code: string) =>
      Promise.resolve(hash === `secret:${code}`),
    ),
  };
  const mail = {
    sendEmailVerification: jest.fn((message: { code: string }) => {
      sentCodes.push(message.code);
      return Promise.resolve();
    }),
  };

  async function expectErrorCode(promise: Promise<unknown>, code: string): Promise<void> {
    await expect(promise).rejects.toMatchObject({ response: expect.objectContaining({ code }) });
  }

  function currentAccount(): UserWithRoles {
    if (!account) throw new Error('Expected a stored account');
    return account;
  }

  beforeEach(async () => {
    attempts = [];
    account = null;
    sentCodes = [];
    tokenSequence = 0;
    codeSequence = 0;
    jest.clearAllMocks();
    const values: Record<string, number | string> = {
      'auth.verificationCodeTtlSeconds': 600,
      'auth.verificationCodeMaxAttempts': 5,
      'auth.adminTwoStepMode': 'forced',
    };
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: AuthRepository, useValue: repository },
        { provide: AuthCryptoService, useValue: crypto },
        { provide: UsersService, useValue: users },
        { provide: MailService, useValue: mail },
        {
          provide: ConfigService,
          useValue: { getOrThrow: (key: string): number | string => values[key] ?? 1 },
        },
        {
          provide: getDataSourceToken(),
          useValue: {
            transaction: (work: (manager: object) => Promise<unknown>): Promise<unknown> =>
              work({}),
          },
        },
      ],
    }).compile();
    service = module.get(AuthService);
  });

  it('rejects the code from a later re-registration on the earlier registrant attempt', async () => {
    const victim = await service.register('Victim Owner', 'victim@example.com', 'victim-password');
    const attacker = await service.register(
      'Attacker',
      ' VICTIM@example.com ',
      'attacker-password',
    );
    const [victimCode, attackerCode] = sentCodes;
    if (!victimCode || !attackerCode) throw new Error('Expected two verification emails');

    expect(attacker.registrationId).toBe(victim.registrationId);
    expect(attacker.registrationToken).not.toBe(victim.registrationToken);
    expect(attacker).toEqual({
      registrationId: accountId,
      registrationToken: expect.any(String),
      verificationExpiresIn: 600,
      message: 'Registration accepted; enter the code sent to your email',
    });
    expect(currentAccount().passwordHash).toBe('pw:victim-password');

    await expectErrorCode(
      service.verifyEmail(victim.registrationId, victim.registrationToken, attackerCode),
      'INVALID_OR_EXPIRED_VERIFICATION_CODE',
    );
    expect(currentAccount().status).toBe('pending_verification');

    await expect(
      service.verifyEmail(victim.registrationId, victim.registrationToken, victimCode),
    ).resolves.toEqual({ message: 'Email address verified' });
    expect(currentAccount()).toMatchObject({
      status: 'active',
      fullName: 'Victim Owner',
      passwordHash: 'pw:victim-password',
    });

    await expectErrorCode(
      service.verifyEmail(attacker.registrationId, attacker.registrationToken, attackerCode),
      'INVALID_OR_EXPIRED_VERIFICATION_CODE',
    );
    expect(currentAccount().passwordHash).toBe('pw:victim-password');
  });

  it('activates only the credentials submitted with the confirmed attempt', async () => {
    const squatter = await service.register('Squatter', 'owner@example.com', 'squatter-password');
    const owner = await service.register('Real Owner', 'owner@example.com', 'owner-password');
    const ownerCode = sentCodes[1];
    if (!ownerCode) throw new Error('Expected the owner verification email');

    expect(currentAccount().passwordHash).toBe('pw:squatter-password');
    await service.verifyEmail(owner.registrationId, owner.registrationToken, ownerCode);

    expect(currentAccount()).toMatchObject({
      status: 'active',
      fullName: 'Real Owner',
      passwordHash: 'pw:owner-password',
    });
    expect(users.completePendingRegistration).toHaveBeenCalledWith(
      accountId,
      { fullName: 'Real Owner', passwordHash: 'pw:owner-password' },
      expect.anything(),
    );
    await expectErrorCode(
      service.verifyEmail(squatter.registrationId, squatter.registrationToken, ownerCode),
      'INVALID_OR_EXPIRED_VERIFICATION_CODE',
    );
  });

  it('resends only for the holder of the registration token', async () => {
    const victim = await service.register('Victim Owner', 'victim@example.com', 'victim-password');
    const attacker = await service.register('Attacker', 'victim@example.com', 'attacker-password');

    await expect(
      service.resendVerification(victim.registrationId, 'forged-token'.padEnd(43, 'x')),
    ).resolves.toEqual({
      verificationExpiresIn: 600,
      message: 'If the registration is eligible, a verification code will be sent',
    });
    expect(sentCodes).toHaveLength(2);

    await service.resendVerification(victim.registrationId, victim.registrationToken);
    const [firstVictimCode, , resentVictimCode] = sentCodes;
    if (!firstVictimCode || !resentVictimCode) throw new Error('Expected a resent code');

    await expectErrorCode(
      service.verifyEmail(victim.registrationId, victim.registrationToken, firstVictimCode),
      'INVALID_OR_EXPIRED_VERIFICATION_CODE',
    );
    await expectErrorCode(
      service.verifyEmail(attacker.registrationId, attacker.registrationToken, resentVictimCode),
      'INVALID_OR_EXPIRED_VERIFICATION_CODE',
    );
    await service.verifyEmail(victim.registrationId, victim.registrationToken, resentVictimCode);
    expect(currentAccount().passwordHash).toBe('pw:victim-password');
  });

  it('rejects a registration token presented with another account identifier', async () => {
    const victim = await service.register('Victim Owner', 'victim@example.com', 'victim-password');
    const code = sentCodes[0];
    if (!code) throw new Error('Expected a verification email');

    await expectErrorCode(
      service.verifyEmail('5d2b3c1a-8e4f-4b6a-9c7d-1e2f3a4b5c6d', victim.registrationToken, code),
      'INVALID_OR_EXPIRED_VERIFICATION_CODE',
    );
    expect(currentAccount().status).toBe('pending_verification');
  });
});
