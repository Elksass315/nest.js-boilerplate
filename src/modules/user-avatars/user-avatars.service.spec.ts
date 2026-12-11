import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import type { EntityManager } from 'typeorm';

import { RequestContextService } from '@/core/request-context/request-context.service';
import { FilesService } from '@/modules/files';
import { UsersService } from '@/modules/users';

import { AvatarImageService } from './avatar-image.service';
import { UserAvatarsRepository } from './user-avatars.repository';
import { UserAvatarsService } from './user-avatars.service';

describe(UserAvatarsService.name, () => {
  const repository = {
    findByUserId: jest.fn(),
    remove: jest.fn(),
    save: jest.fn(),
  };
  const manager = {} as EntityManager;
  let service: UserAvatarsService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        UserAvatarsService,
        { provide: UserAvatarsRepository, useValue: repository },
        { provide: FilesService, useValue: {} },
        { provide: AvatarImageService, useValue: {} },
        { provide: UsersService, useValue: {} },
        { provide: RequestContextService, useValue: {} },
        { provide: getDataSourceToken(), useValue: { manager } },
      ],
    }).compile();
    service = module.get(UserAvatarsService);
  });

  it('returns the associated file ID or null', async () => {
    repository.findByUserId.mockResolvedValue({ fileId: 'file-1' });
    await expect(service.findFileId(manager, 'user-1')).resolves.toBe('file-1');
    repository.findByUserId.mockResolvedValue(null);
    await expect(service.findFileId(manager, 'user-1')).resolves.toBeNull();
  });

  it('replaces an association within the caller transaction', async () => {
    await service.attach(manager, 'user-1', 'file-2');
    expect(repository.remove).toHaveBeenCalledWith(manager, 'user-1');
    expect(repository.save).toHaveBeenCalledWith(manager, 'user-1', 'file-2');
  });

  it('removes an association idempotently', async () => {
    await service.remove(manager, 'user-1');
    expect(repository.remove).toHaveBeenCalledWith(manager, 'user-1');
  });

  describe('replaceOwnAvatar object lifecycle', () => {
    const preparedKey = 'ready/file-1';
    let storage: Set<string>;
    let associations: Map<string, string>;
    let claimFailure: Error | null;
    let holdPrepare: Promise<void> | null;

    beforeEach(async () => {
      storage = new Set();
      associations = new Map();
      claimFailure = null;
      holdPrepare = null;
      repository.findByUserId.mockImplementation((_manager: EntityManager, userId: string) => {
        const fileId = associations.get(userId);
        return Promise.resolve(fileId ? { fileId } : null);
      });
      repository.remove.mockImplementation((_manager: EntityManager, userId: string) => {
        associations.delete(userId);
        return Promise.resolve();
      });
      repository.save.mockImplementation(
        (_manager: EntityManager, userId: string, fileId: string) => {
          associations.set(userId, fileId);
          return Promise.resolve();
        },
      );
      const files = {
        readUploadedForOwner: jest.fn().mockResolvedValue({}),
        // Same key for every request of one file, like the real deterministic key.
        prepareReplacement: jest.fn().mockImplementation(async () => {
          await holdPrepare;
          storage.add(preparedKey);
          return Promise.resolve({ fileId: 'file-1', provider: 'local', storageKey: preparedKey });
        }),
        discardPrepared: jest.fn().mockImplementation(() => {
          storage.delete(preparedKey);
          return Promise.resolve();
        }),
        claimPrepared: jest.fn().mockImplementation(() => {
          if (claimFailure) return Promise.reject(claimFailure);
          return Promise.resolve({});
        }),
        markDeletingForOwner: jest.fn().mockResolvedValue(undefined),
        enqueueClaimCleanup: jest.fn().mockResolvedValue(undefined),
      };
      const module = await Test.createTestingModule({
        providers: [
          UserAvatarsService,
          { provide: UserAvatarsRepository, useValue: repository },
          { provide: FilesService, useValue: files },
          {
            provide: AvatarImageService,
            useValue: {
              getLimits: (): { maxBytes: number } => ({ maxBytes: 1024 }),
              sanitize: jest
                .fn()
                .mockResolvedValue({ bytes: Buffer.from('x'), mimeType: 'image/png' }),
            },
          },
          {
            provide: UsersService,
            useValue: {
              getSelf: jest.fn().mockResolvedValue({ id: 'user-1' }),
              recordSecurityAudit: jest.fn().mockResolvedValue(undefined),
            },
          },
          {
            provide: RequestContextService,
            useValue: { getCorrelationId: (): string => 'corr-1' },
          },
          {
            provide: getDataSourceToken(),
            useValue: {
              manager,
              transaction: (work: (m: EntityManager) => Promise<unknown>): Promise<unknown> =>
                work(manager),
            },
          },
        ],
      }).compile();
      service = module.get(UserAvatarsService);
    });

    it('keeps the live avatar object when a concurrent identical request loses the claim', async () => {
      // The slow request passes the pre-check, then stalls before preparing; the fast one commits
      // first, so the slow one reaches the idempotent claim path.
      let release: () => void = () => undefined;
      holdPrepare = new Promise<void>((resolve) => {
        release = resolve;
      });
      const slow = service.replaceOwnAvatar('user-1', 'file-1');
      await new Promise((resolve) => setImmediate(resolve));
      holdPrepare = null;
      await service.replaceOwnAvatar('user-1', 'file-1');
      release();
      await slow;
      expect(associations.get('user-1')).toBe('file-1');
      expect(storage.has(preparedKey)).toBe(true);
    });

    it('keeps the live avatar object when a retry reaches the idempotent claim path', async () => {
      await service.replaceOwnAvatar('user-1', 'file-1');
      // A retry whose pre-check ran before the first request committed.
      repository.findByUserId.mockResolvedValueOnce(null);
      await service.replaceOwnAvatar('user-1', 'file-1');
      expect(storage.has(preparedKey)).toBe(true);
    });

    it('keeps the live avatar object when a later claim fails after another committed', async () => {
      await service.replaceOwnAvatar('user-1', 'file-1');
      repository.findByUserId.mockResolvedValueOnce(null);
      associations.set('user-1', 'file-0');
      claimFailure = new Error('file no longer claimable');
      await expect(service.replaceOwnAvatar('user-1', 'file-1')).rejects.toThrow(
        'file no longer claimable',
      );
      expect(storage.has(preparedKey)).toBe(true);
    });
  });
});
