import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { isAdministrator } from '@/common/guards/privileged-role.util';

export type VisibilityMode = 'ALL' | 'TEAM';
export type OwnedEntity = 'Customer' | 'Lead' | 'Deal';

/** Absent, null or malformed settings always preserve the existing tenant-wide behavior. */
export function visibilityModeFromSettings(settings: unknown): VisibilityMode {
  if (!settings || typeof settings !== 'object') return 'ALL';
  const raw = (settings as Record<string, unknown>).recordVisibility;
  const mode = typeof raw === 'string' ? raw : (raw as Record<string, unknown> | undefined)?.mode;
  return mode === 'TEAM' ? 'TEAM' : 'ALL';
}

type Where = Record<string, unknown>;

function teamCondition(user: AuthenticatedUser): Where {
  const teamIds = user.teamIds ?? [];
  return teamIds.length ? { teamId: { in: teamIds } } : { teamId: { in: [] as string[] } };
}

/** Row predicate for records that carry ownerId/teamId. Empty means no extra filter. */
export function recordVisibilityWhere(
  user: AuthenticatedUser | undefined,
  _entity: OwnedEntity,
): Where {
  if (!user || user.visibilityMode !== 'TEAM' || isAdministrator(user.roles)) return {};
  return {
    OR: [{ ownerId: user.id }, teamCondition(user), { ownerId: null, teamId: null }],
  };
}

/**
 * Predicate for resources without their own owner/team, inherited through a
 * parent Customer/Lead/Deal relation. Callers pass the relation names available
 * on that Prisma model.
 */
export function relatedVisibilityWhere(
  user: AuthenticatedUser | undefined,
  relations: string[],
  ownUserField?: string,
): Where {
  if (!user || user.visibilityMode !== 'TEAM' || isAdministrator(user.roles)) return {};
  const ownedByRelation: Record<string, 'Customer' | 'Lead' | 'Deal'> = {
    customer: 'Customer',
    lead: 'Lead',
    deal: 'Deal',
  };
  const or: Where[] = relations.map((name) => {
    if (name === 'contact') return { contact: relatedVisibilityWhere(user, ['customer']) };
    const entity = ownedByRelation[name];
    return entity ? { [name]: recordVisibilityWhere(user, entity) } : {};
  });
  if (ownUserField) or.push({ [ownUserField]: user.id });
  return { OR: or };
}

/** Adds a visibility predicate to an existing where object without clobbering search ORs. */
export function addVisibility<T extends Where>(where: T, visibility: Where): void {
  if (Object.keys(visibility).length) {
    (where as Where).AND = [...(((where as Where).AND as Where[]) ?? []), visibility];
  }
}

/** Visibility predicate for an entity referenced by a create/update DTO. */
export function visibleParentWhere(
  user: AuthenticatedUser | undefined,
  kind: 'customer' | 'contact' | 'lead' | 'deal' | 'task',
): Where {
  if (!user || user.visibilityMode !== 'TEAM' || isAdministrator(user.roles)) return {};
  switch (kind) {
    case 'customer':
      return recordVisibilityWhere(user, 'Customer');
    case 'lead':
      return recordVisibilityWhere(user, 'Lead');
    case 'deal':
      return recordVisibilityWhere(user, 'Deal');
    case 'contact':
      return relatedVisibilityWhere(user, ['customer']);
    case 'task':
      return relatedVisibilityWhere(user, ['customer', 'lead', 'deal'], 'assigneeId');
    default:
      return {};
  }
}

export function reportVisibilityWhere(user: AuthenticatedUser | undefined): Where {
  if (!user || user.visibilityMode !== 'TEAM' || isAdministrator(user.roles)) return {};
  return { generatedById: user.id };
}
