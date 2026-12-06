# Feature flags module

## Purpose and scope

The module owns global, runtime boolean switches for reusable deployments. It intentionally does not
implement user targeting, percentage rollout, scheduled activation, experiments, or environment
overrides. Those policies require project-specific evidence and a separate design review.

Other modules evaluate a registered flag through the exported `FeatureFlagsService.isEnabled(key)`
method. Unknown keys fail explicitly instead of silently enabling or disabling behavior.

## API contracts

All routes are versioned under `/api/v1/feature-flags`; each route declares `RequirePermissions`,
which installs the authorization guard and documents bearer authentication.
Administrators and super administrators may list and read flags; only super administrators may
create or change them. Collection responses use canonical page/limit pagination.

| Method | Route                 | Policy                 | Success | Reachable errors                         |
| ------ | --------------------- | ---------------------- | ------- | ---------------------------------------- |
| GET    | `/feature-flags`      | `feature-flags.read`   | 200     | 401, 403, 422                            |
| GET    | `/feature-flags/:key` | `feature-flags.read`   | 200     | 401, 403, 404                            |
| POST   | `/feature-flags`      | `feature-flags.manage` | 201     | 401, 403, 409, 422                       |
| PATCH  | `/feature-flags/:key` | `feature-flags.manage` | 200     | 401, 403, 404, 409 version conflict, 422 |

Updates include `expectedVersion`; stale concurrent changes fail with
`FEATURE_FLAG_VERSION_CONFLICT`. Stable module errors are `FEATURE_FLAG_NOT_FOUND`,
`FEATURE_FLAG_ALREADY_EXISTS`, and `FEATURE_FLAG_VERSION_CONFLICT`.

## Data, security, and observability

`feature_flags` stores the immutable key, operator description, boolean state, version, and last
actor. `feature_flag_audits` is append-only and records every effective creation/change with actor,
request ID, correlation ID, old state, and new state in the same database transaction. No endpoint
deletes flags, preventing an operator action from silently changing unknown-key behavior.

Migration `1787270400000-CreateFeatureFlags` owns both tables and their constraints. Seed
`1787587385000-feature-flags-rbac` adds read and manage permissions but creates no flags, keeping the template
free of project-specific behavior.

## Verification and rollback

Unit tests cover evaluation, pagination, creation auditing, duplicate keys, stale updates, and
idempotent updates. Migration and seed validation cover schema creation/reversion and immutable RBAC
data. Rollback removes the audit table before the flag table; application code using a flag must be
removed or disabled before reverting the migration.
