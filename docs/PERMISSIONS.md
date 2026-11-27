# Permissions

## RBAC catalogue

`src/auth/auth.constants.ts` defines canonical permissions such as `customers:read`, `deals:write`, `settings:read` and `audit:read`. Seeded roles are ADMIN, MANAGER, SALES_REP and VIEWER. ADMIN and SUPER_ADMIN bypass permission checks and can manage privileged roles.

## Enforcement

`RbacGuard` reads permissions from the database on each request via `JwtStrategy`, so role changes take effect without token refresh. Controllers declare requirements with `@Permissions()`. Record visibility is an additional row-level filter layered on top of RBAC; it is not a second permission system.

## Custom roles and privilege escalation

Custom roles may only grant permissions the creator holds. API-key scopes are likewise bounded by the creator's own permissions; `*:*`/`*` requires an administrator.

## Visibility exception

Administrators retain access to all tenant records in `TEAM` mode. Other users see only owned, team and unassigned records. See [MULTI_TENANCY.md](MULTI_TENANCY.md).

## Audit

Role, user, team and permission changes are written to the tenant-scoped audit log. Most non-auth audit events do not include IP/user-agent; authentication events do.
