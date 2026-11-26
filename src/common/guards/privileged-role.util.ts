import { ForbiddenException } from '@nestjs/common';
import { ADMIN_ROLES } from '../decorators/access.decorator';

/** Roles that grant the RBAC bypass. They must never be assignable by non-admins. */
export function isPrivilegedRoleName(name: string): boolean {
  return ADMIN_ROLES.includes(name);
}

export function isAdministrator(roles: string[] = []): boolean {
  return roles.some(isPrivilegedRoleName);
}

/**
 * Backend enforcement for privileged role assignment/modification.
 * Callers must pass the actor's roles as resolved by JwtStrategy (DB-sourced).
 */
export function assertCanManagePrivilegedRoles(
  actorRoles: string[] | undefined,
  targetRoleNames: string[],
): void {
  if (targetRoleNames.some(isPrivilegedRoleName) && !isAdministrator(actorRoles ?? [])) {
    throw new ForbiddenException('Only an administrator may assign or modify privileged roles.');
  }
}
