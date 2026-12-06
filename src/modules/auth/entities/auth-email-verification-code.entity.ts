import { Check, Column, Entity, ForeignKey, Index } from 'typeorm';

import { AppBaseEntity } from '@/shared/entities/app-base.entity';

@Entity({ name: 'auth_email_verification_codes' })
@Index('IDX_auth_email_verification_codes_user_active', ['userId', 'consumedAt', 'createdAt'])
@Index('IDX_auth_email_verification_codes_registration', ['registrationTokenHash', 'createdAt'])
@Check('CHK_auth_email_verification_codes_attempts', '"attempts" >= 0')
@Check(
  'CHK_auth_email_verification_codes_registration',
  '("registration_token_hash" IS NULL) = ("full_name" IS NULL) AND ("registration_token_hash" IS NULL) = ("password_hash" IS NULL)',
)
export class AuthEmailVerificationCodeEntity extends AppBaseEntity {
  @ForeignKey('UserEntity', { name: 'FK_auth_email_verification_codes_user', onDelete: 'CASCADE' })
  @Column({ name: 'user_id', type: 'uuid' })
  public userId!: string;

  /**
   * SHA-256 of the opaque per-attempt secret returned only to the registering caller. Null only
   * for rows written before registration attempts were bound; such rows can never be confirmed.
   */
  @Column({ name: 'registration_token_hash', type: 'varchar', length: 64, nullable: true })
  public registrationTokenHash!: string | null;

  /** Name submitted with this attempt; applied to the account only when this attempt confirms. */
  @Column({ name: 'full_name', type: 'varchar', length: 160, nullable: true })
  public fullName!: string | null;

  /** Argon2id hash submitted with this attempt; applied only when this attempt confirms. */
  @Column({ name: 'password_hash', type: 'varchar', length: 255, nullable: true })
  public passwordHash!: string | null;

  @Column({ name: 'code_hash', type: 'varchar', length: 255 })
  public codeHash!: string;

  @Column({ type: 'integer', default: 0 })
  public attempts!: number;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  public expiresAt!: Date;

  @Column({ name: 'consumed_at', type: 'timestamptz', nullable: true })
  public consumedAt!: Date | null;
}
