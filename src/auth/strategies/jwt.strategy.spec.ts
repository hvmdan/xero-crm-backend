import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy visibility context', () => {
  const prisma = { user: { findFirst: jest.fn() } };
  const config = { get: jest.fn().mockReturnValue('test-secret') };
  const strategy = new JwtStrategy(config as never, prisma as never);
  const payload = { sub: 'u1', tid: 't1', type: 'access', jti: 's1' };

  const user = (settings: unknown) => ({
    id: 'u1',
    tenantId: 't1',
    email: 'user@example.invalid',
    firstName: 'Test',
    lastName: 'User',
    status: 'ACTIVE',
    roles: [{ name: 'SALES_REP', permissions: [{ name: 'customers:read' }] }],
    teamMemberships: [{ teamId: 'team1' }],
    tenant: { settings },
    emailVerifiedAt: new Date(),
  });

  it('adds team ids and reads TEAM mode from tenant settings', async () => {
    prisma.user.findFirst.mockResolvedValueOnce(user({ recordVisibility: { mode: 'TEAM' } }));
    const result = await strategy.validate(payload);
    expect(result.teamIds).toEqual(['team1']);
    expect(result.visibilityMode).toBe('TEAM');
  });

  it('defaults to ALL for null settings', async () => {
    prisma.user.findFirst.mockResolvedValueOnce(user(null));
    const result = await strategy.validate(payload);
    expect(result.visibilityMode).toBe('ALL');
  });
});
