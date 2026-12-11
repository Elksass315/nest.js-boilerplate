import type { MigrationInterface, QueryRunner } from 'typeorm';

export class BindEmailVerificationToRegistration1787900000000 implements MigrationInterface {
  public readonly name = 'BindEmailVerificationToRegistration1787900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "auth_email_verification_codes"
        ADD COLUMN "registration_token_hash" varchar(64),
        ADD COLUMN "full_name" varchar(160),
        ADD COLUMN "password_hash" varchar(255),
        ADD CONSTRAINT "CHK_auth_email_verification_codes_registration" CHECK (
          ("registration_token_hash" IS NULL) = ("full_name" IS NULL)
          AND ("registration_token_hash" IS NULL) = ("password_hash" IS NULL)
        )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_auth_email_verification_codes_registration" ON "auth_email_verification_codes" ("registration_token_hash", "created_at")',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IDX_auth_email_verification_codes_registration"');
    await queryRunner.query(`
      ALTER TABLE "auth_email_verification_codes"
        DROP CONSTRAINT "CHK_auth_email_verification_codes_registration",
        DROP COLUMN "password_hash",
        DROP COLUMN "full_name",
        DROP COLUMN "registration_token_hash"
    `);
  }
}
