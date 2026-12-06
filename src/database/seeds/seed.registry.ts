import type { SeedDefinition } from './seed.types';
import { rbacSeed } from './1786489546000-rbac.seed';
import { teamInvitationsRbacSeed } from './1787046451000-team-invitations-rbac.seed';
import { securityAuditRbacSeed } from './1787081583000-security-audit-rbac.seed';
import { featureFlagsRbacSeed } from './1787587385000-feature-flags-rbac.seed';
import { userPermissionOverridesRbacSeed } from './1787786213000-user-permission-overrides-rbac.seed';

export const SEED_REGISTRY: readonly SeedDefinition[] = [
  rbacSeed,
  teamInvitationsRbacSeed,
  securityAuditRbacSeed,
  featureFlagsRbacSeed,
  userPermissionOverridesRbacSeed,
];
