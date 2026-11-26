import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EmailVerificationGuard } from './email-verification.guard';

function context(user: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => () => undefined,
    getClass: () => class {},
  } as unknown as ExecutionContext;
}

describe('EmailVerificationGuard', () => {
  const metadata: Record<string, unknown> = {};
  const reflector = {
    getAllAndOverride: jest.fn((key: string) => metadata[key]),
  } as unknown as Reflector;
  const guard = new EmailVerificationGuard(reflector);

  beforeEach(() => {
    for (const key of Object.keys(metadata)) delete metadata[key];
  });

  it('allows public routes', () => {
    metadata.isPublic = true;
    expect(() => guard.canActivate(context({ emailVerifiedAt: null }))).not.toThrow();
  });

  it('allows explicitly exempted self-service routes', () => {
    metadata.allowUnverified = true;
    expect(() => guard.canActivate(context({ emailVerifiedAt: null }))).not.toThrow();
  });

  it('rejects unverified users on protected routes', () => {
    expect(() => guard.canActivate(context({ emailVerifiedAt: null }))).toThrow(
      ForbiddenException,
    );
  });

  it('allows verified users', () => {
    expect(() => guard.canActivate(context({ emailVerifiedAt: new Date() }))).not.toThrow();
  });
});
