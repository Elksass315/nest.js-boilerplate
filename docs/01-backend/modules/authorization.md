# Authorization Module

## Purpose and scope

`authorization` owns fixed RBAC role and permission definitions, effective-permission resolution,
the authenticated principal contract, authorization decorators, and `PermissionsGuard`. It does not
authenticate credentials, issue tokens, assign roles to users, or expose role/permission mutation
APIs.

## Structure and public surface

The controller lists roles, the service resolves policy, and the concrete repository exclusively
queries authorization tables. The public index exports the module/service, typed principal,
role/permission contracts, and decorators/guard required by owning feature modules. Entities and the
repository remain private.

## RBAC policy

| Role          | Permissions                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `super_admin` | User/session administration, cross-user security-audit lookup, plus all four `team.invitations.*` permissions      |
| `admin`       | `users.read` plus all invitation permissions; service policy limits this role to inviting ordinary `user` accounts |
| `user`        | none; authenticated self-service only                                                                              |

Definitions are seeded and immutable through the API. `RequireAuthenticated` checks for a principal;
`RequirePermissions` additionally requires every declared permission. Missing principals produce
`401 UNAUTHORIZED`; inadequate permissions produce `403 FORBIDDEN`. Both decorators only record
policy metadata and attach the named Swagger bearer security requirement; enforcement comes from the
global guard below, so no route depends on a per-route `UseGuards`. Anonymous routes use the
explicit `Public` marker.

## Default-deny route policy

`PermissionsGuard` is a global guard. `AuthModule` registers it as an `APP_GUARD` directly after the
access-token guard, because Nest runs global guards in registration order and the principal must be
hydrated first. Both modules are mandatory capabilities, so every generated profile gets the same
policy whichever optional modules it keeps. For every routed request the guard reads the handler,
then the class:

| Declared policy (handler or class) | Anonymous          | Authenticated, missing permission | Authorized      |
| ---------------------------------- | ------------------ | --------------------------------- | --------------- |
| `RequirePermissions(...)`          | 401 `UNAUTHORIZED` | 403 `FORBIDDEN`                   | allowed         |
| `RequireAuthenticated()`           | 401 `UNAUTHORIZED` | allowed                           | allowed         |
| `Public()` only                    | allowed            | allowed                           | allowed         |
| none                               | 403 `FORBIDDEN`    | 403 `FORBIDDEN`                   | 403 `FORBIDDEN` |

A handler-level `RequirePermissions` overrides a class-level one. Authenticated or permission
metadata at either level wins over `Public`, so `Public` can never weaken a protected route;
combining them is still rejected by the route-policy test as ambiguous. A route without any policy
is a programming error and is denied for every caller, including super administrators. A present
but malformed or invalid bearer header is still rejected with `401 UNAUTHORIZED` by the access-token
guard before this guard runs, even on `Public` routes. Swagger UI and its JSON/YAML documents are
mounted as Express middleware outside the Nest router and are governed by `SWAGGER_ACCESS`, not by
this guard.

Three layers keep policies explicit: the static API contract checker
(`tools/check-api-contracts.mjs`) rejects undecorated route methods; the unit test
`src/apps/api/route-access-policy.spec.ts` walks the real API module graph without PostgreSQL or
Redis and asserts that every registered route declares a policy, that anonymous access is limited to
a reviewed allowlist, and that the global guards are registered in the right order; and the runtime
guard denies anything that still slips through.

## API contracts

| Method | Route                  | Policy       | Success | Reachable errors                                    |
| ------ | ---------------------- | ------------ | ------- | --------------------------------------------------- |
| GET    | `/authorization/roles` | `users.read` | 200     | 401 `UNAUTHORIZED`, 403 `FORBIDDEN`, 422 validation |

The route accepts `page` and `limit` and returns the canonical offset page of role IDs, keys, names,
descriptions, and effective permission keys. Swagger documents exact payloads.

## Data, migration, and seed

`authorization_roles`, `authorization_permissions`, and `authorization_role_permissions` use UUID
base entities, unique stable keys, unique role-permission pairs, and cascading internal foreign keys.
Seed `1786489546000-rbac` installs the base deterministic IDs. Immutable seed `1787046451000-team-invitations-rbac`
adds invitation permissions without changing the checksum of the applied base seed. Applied seed
content must never be edited; policy changes require a new ordered seed. Immutable seed
`1787081583000-security-audit-rbac` adds `users.security-audits.read.any` only to `super_admin`; administrators
retain read-only user lookup but cannot inspect another user's security history.
Immutable seed `1787587385000-feature-flags-rbac` grants `feature-flags.read` to administrators and super
administrators, while `feature-flags.manage` remains restricted to super administrators.

## Security and observability

The authenticated principal is populated by the auth access-token guard and contains current user
ID, optional session ID, auth version, role keys, and resolved permissions. The session ID is present
for token-authenticated requests and allows logout/session workflows without exposing persistence
entities. Authorization continues to trust only the current principal produced from live user and
session state.

Authorization errors use the global localized error contract and retain request/correlation IDs. No
credentials or personal data enter RBAC logs.

`PrincipalCacheService` (exported) owns the Redis copy of the resolved principal and its session and
user invalidation markers. Any new code path that changes a user's status, roles, permissions, or
`authVersion` must call `invalidateUser`; any new session-revocation path must call
`invalidateSession`. Role definitions change only through seeds, so they are bounded by the cache
expiry rather than invalidated.

Per-user permission overrides are resolved live as role permissions plus explicit grants minus
explicit revokes. Collection and authentication resolution load all overrides and permission keys
in bounded batch queries. The override management permission is seeded only for `super_admin`, and
mutation independently verifies that the live principal has a real `super_admin` role. Explicit
grants cannot delegate `users.permissions.manage` or `users.roles.manage`.

## Test strategy and change impact

Unit tests cover pagination, batched effective permissions, missing roles, incomplete role sets,
successful authorization, absent authentication, inadequate permissions, public routes, default
denial of undeclared routes, and `Public` never weakening a protected policy. The API route-policy
test enumerates every controller route of the real application module graph. Service and E2E tests
prove that a delegated management permission cannot mutate overrides. Migration/seed validation
confirms constraints and immutable reference data in PostgreSQL.

## Cursor pagination rationale

Not applicable. The fixed role set is small and uses offset pagination to preserve one collection
contract across business APIs.

Users inherit role permissions by default. Super administrators may manage per-user grant and revoke
overrides; effective permissions are resolved live as role permissions plus grants minus revokes.

**Navigation:** [Previous: Auth and Sessions Module](auth.md) | [Documentation Index](../../README.md) | [Next: Files Module](files.md)
