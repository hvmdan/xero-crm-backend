import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RbacGuard } from './rbac.guard';

function context(user: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => () => undefined,
    getClass: () => class {},
  } as unknown as ExecutionContext;
}

describe('RbacGuard', () => {
  let guard: RbacGuard;
  let reflector: Reflector;

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest.fn((key: string) => {
        if (key === 'roles') return ['MANAGER'];
        if (key === 'permissions') return ['deals:write'];
        return false;
      }),
    } as unknown as Reflector;
    guard = new RbacGuard(reflector);
  });

  it('allows admins regardless of declared roles/permissions', () => {
    expect(
      guard.canActivate(context({ roles: ['ADMIN'], permissions: [] })),
    ).toBe(true);
  });

  it('allows a user with the required role and permission', () => {
    expect(
      guard.canActivate(context({ roles: ['MANAGER'], permissions: ['deals:write'] })),
    ).toBe(true);
  });

  it('rejects a user with the role but missing permission', () => {
    expect(() =>
      guard.canActivate(context({ roles: ['MANAGER'], permissions: ['deals:read'] })),
    ).toThrow(ForbiddenException);
  });

  it('rejects unauthenticated requests', () => {
    expect(() => guard.canActivate(context(undefined))).toThrow(UnauthorizedException);
  });

  it('supports wildcard permissions', () => {
    expect(
      guard.canActivate(context({ roles: ['MANAGER'], permissions: ['deals:*'] })),
    ).toBe(true);
  });
});
