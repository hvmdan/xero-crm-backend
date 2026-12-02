import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import {
  recordVisibilityWhere,
  relatedVisibilityWhere,
  reportVisibilityWhere,
  visibilityModeFromSettings,
} from './visibility.util';

const user = (overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser => ({
  id: 'u1',
  tenantId: 't1',
  email: 'user@example.invalid',
  firstName: 'Test',
  lastName: 'User',
  roles: ['SALES_REP'],
  permissions: [],
  status: 'ACTIVE',
  teamIds: ['team1'],
  visibilityMode: 'TEAM',
  ...overrides,
});

describe('record visibility policy', () => {
  it('defaults to ALL for absent or malformed settings', () => {
    expect(visibilityModeFromSettings(null)).toBe('ALL');
    expect(visibilityModeFromSettings({ recordVisibility: 'UNKNOWN' })).toBe('ALL');
    expect(visibilityModeFromSettings({ recordVisibility: { mode: 'TEAM' } })).toBe('TEAM');
  });

  it('keeps tenant-wide access in ALL mode and for administrators', () => {
    expect(recordVisibilityWhere(user({ visibilityMode: 'ALL' }), 'Customer')).toEqual({});
    expect(recordVisibilityWhere(user({ roles: ['ADMIN'] }), 'Customer')).toEqual({});
    expect(recordVisibilityWhere(undefined, 'Customer')).toEqual({});
  });

  it('limits TEAM mode to owned, team and unowned records', () => {
    expect(recordVisibilityWhere(user(), 'Customer')).toEqual({
      OR: [{ ownerId: 'u1' }, { teamId: { in: ['team1'] } }, { ownerId: null, teamId: null }],
    });
  });

  it('inherits visibility through related record relations', () => {
    expect(relatedVisibilityWhere(user(), ['customer', 'lead'], 'assigneeId')).toEqual({
      OR: [
        { customer: { OR: [{ ownerId: 'u1' }, { teamId: { in: ['team1'] } }, { ownerId: null, teamId: null }] } },
        { lead: { OR: [{ ownerId: 'u1' }, { teamId: { in: ['team1'] } }, { ownerId: null, teamId: null }] } },
        { assigneeId: 'u1' },
      ],
    });
  });

  it('uses customer visibility for related contact relations', () => {
    const where = relatedVisibilityWhere(user(), ['customer', 'contact'], 'actorId');
    expect(where.OR).toEqual([
      { customer: { OR: [{ ownerId: 'u1' }, { teamId: { in: ['team1'] } }, { ownerId: null, teamId: null }] } },
      {
        contact: {
          OR: [
            {
              customer: {
                OR: [{ ownerId: 'u1' }, { teamId: { in: ['team1'] } }, { ownerId: null, teamId: null }],
              },
            },
          ],
        },
      },
      { actorId: 'u1' },
    ]);
  });

  it('scopes generated reports to their creator', () => {
    expect(reportVisibilityWhere(user())).toEqual({ generatedById: 'u1' });
    expect(reportVisibilityWhere(user({ roles: ['ADMIN'] }))).toEqual({});
  });
});
