import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Seed files moved from sequential prefixes (`002`-`006`) to epoch-millisecond prefixes. A seed's
 * checksum covers its ID, so each history row is rewritten with the new ID and checksum together.
 * A row is rewritten only when it still carries the checksum this template shipped; a project that
 * changed a seed before applying it keeps its row and must reconcile that seed by hand.
 */
const RENAMES = [
  [
    '002-rbac',
    'e7977f4ee4d6ca960a731e6562114cae0a3666f095f0a4b42b6749dce2ce1993',
    '1786489546000-rbac',
    '704b25bf412d2d8341a4a08870edb78740dbb133a679219eedc0cc5b9b9a2291',
  ],
  [
    '003-team-invitations-rbac',
    '5c611b564ebce497d8a0586aa4433f1ed08f6aba16d645e40ba4c08b8f74d998',
    '1787046451000-team-invitations-rbac',
    'faceb40cee95cb8896de8fbe0b318333a5de1e72031e1b005a6db679ea8a1daf',
  ],
  [
    '004-security-audit-rbac',
    'de4d92cae07ce77a352221358471299774ae926dc2c602e586f7ab978a118656',
    '1787081583000-security-audit-rbac',
    '7d8b7879fad14d565a605b3f7495239f9798af2f9f42a18a759623916562d482',
  ],
  [
    '005-feature-flags-rbac',
    '1d11851673038abc55be19cebb97fb900cec008948338f35e12efe59e8f6e48d',
    '1787587385000-feature-flags-rbac',
    'ab38161132e23dbdcde1d75c806ff5e1dac91b5bcec4c573fc6b21c88380a166',
  ],
  [
    '006-user-permission-overrides-rbac',
    '77e7bd7d2f2700b8a439bcdc086b80eb18403c7b50e4e8ddc71f084945907304',
    '1787786213000-user-permission-overrides-rbac',
    '6e38e8948a0f5617178e3aa7196627b1216943858a767945fb000d33097256fd',
  ],
] as const;

export class RenameSeedHistoryIdsToEpoch1796505921000 implements MigrationInterface {
  public name = 'RenameSeedHistoryIdsToEpoch1796505921000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [oldId, oldChecksum, newId, newChecksum] of RENAMES) {
      await queryRunner.query(
        'UPDATE "app_seed_history" SET "id" = $1, "checksum" = $2 WHERE "id" = $3 AND "checksum" = $4',
        [newId, newChecksum, oldId, oldChecksum],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [oldId, oldChecksum, newId, newChecksum] of RENAMES) {
      await queryRunner.query(
        'UPDATE "app_seed_history" SET "id" = $1, "checksum" = $2 WHERE "id" = $3 AND "checksum" = $4',
        [oldId, oldChecksum, newId, newChecksum],
      );
    }
  }
}
