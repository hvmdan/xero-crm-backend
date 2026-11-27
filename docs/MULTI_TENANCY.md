# Multi-tenancy

## Tenant isolation

Registration creates a tenant. Every tenant-scoped Prisma model carries `tenantId`; services include it in all reads and writes. The tenant ID comes from the validated JWT, never from a request body. Cross-tenant reads and deletes return 404. Global tables such as `Permission` are intentionally tenant-independent.

## Record visibility

Tenant-wide access is the default. An administrator may set `Tenant.settings.recordVisibility = { "mode": "TEAM" }`. In TEAM mode, Customer/Lead/Deal records are visible when:

- `ownerId = user.id`, or
- `teamId` is one of the user's `TeamMember` rows, or
- both owner and team are null (unassigned).

Administrators bypass the predicate using the existing `isAdministrator(roles)` helper. Team role (`MEMBER`/`LEAD`) does not change visibility.

## Related records

Contacts, activities, notes, tasks, files and WhatsApp messages inherit visibility through their parent Customer/Lead/Deal relation. Unparented rows fall back to their author, actor, assignee or uploader. Reports embed a server-controlled visibility snapshot in `filters`; workflow executions are scoped by `payload.actorId`.

## System actors

API keys, scheduled workflows, queue workers and webhook handlers have tenant-wide access. They are not bound to an employee's team visibility and are documented as such. Some related-resource creation paths still need stronger user-context enforcement.

## Tenant status

Only `TRIAL` and `ACTIVE` tenants may authenticate or hold live sessions/API keys/webhook sockets. `SUSPENDED` tenants are rejected in login, refresh, JWT validation, API-key guard and socket handshake.
