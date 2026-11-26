/** Canonical permission catalogue. Seeded once globally; roles connect to these records. */
export const PERMISSION_CATALOGUE: { resource: string; actions: string[] }[] = [
  { resource: 'users', actions: ['read', 'write', 'delete'] },
  { resource: 'teams', actions: ['read', 'write', 'delete'] },
  { resource: 'departments', actions: ['read', 'write', 'delete'] },
  { resource: 'roles', actions: ['read', 'write'] },
  { resource: 'customers', actions: ['read', 'write', 'delete'] },
  { resource: 'contacts', actions: ['read', 'write', 'delete'] },
  { resource: 'leads', actions: ['read', 'write', 'delete'] },
  { resource: 'pipelines', actions: ['read', 'write', 'delete'] },
  { resource: 'deals', actions: ['read', 'write', 'delete'] },
  { resource: 'tasks', actions: ['read', 'write', 'delete'] },
  { resource: 'activities', actions: ['read', 'write', 'delete'] },
  { resource: 'notes', actions: ['read', 'write', 'delete'] },
  { resource: 'workflows', actions: ['read', 'write', 'delete'] },
  { resource: 'notifications', actions: ['read', 'write'] },
  { resource: 'email', actions: ['read', 'send', 'write'] },
  { resource: 'whatsapp', actions: ['read', 'send'] },
  { resource: 'files', actions: ['read', 'write', 'delete'] },
  { resource: 'integrations', actions: ['read', 'write'] },
  { resource: 'webhooks', actions: ['read', 'write'] },
  { resource: 'analytics', actions: ['read'] },
  { resource: 'reports', actions: ['read', 'write'] },
  { resource: 'audit', actions: ['read'] },
  { resource: 'api-keys', actions: ['read', 'write'] },
  { resource: 'settings', actions: ['read', 'write'] },
  { resource: 'ai', actions: ['read', 'write'] },
];

export const MAX_LOGIN_ATTEMPTS = 5;
export const LOCK_DURATION_MINUTES = 15;

/** Only canonical catalogue entries may be created through the API. Wildcards are never allowed. */
export const PERMISSION_NAME_PATTERN = /^[a-z][a-z0-9-]*:(read|write|delete|send)$/;

export function canonicalPermissionNames(): string[] {
  return PERMISSION_CATALOGUE.flatMap(({ resource, actions }) =>
    actions.map((action) => `${resource}:${action}`),
  );
}

export function isCanonicalPermissionName(name: string): boolean {
  return canonicalPermissionNames().includes(name);
}
