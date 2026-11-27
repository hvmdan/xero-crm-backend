import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface AuthenticatedUser {
  id: string;
  tenantId: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
  permissions: string[];
  status: string;
  /** Team memberships resolved from the database on each request. */
  teamIds: string[];
  /** Tenant record-visibility policy; defaults to tenant-wide access. */
  visibilityMode: 'ALL' | 'TEAM';
  /** Present only on access tokens; identifies the Session row for revocation checks. */
  sessionId?: string;
  /** Null until the verification token is consumed. */
  emailVerifiedAt?: Date | string | null;
}

export const CurrentUser = createParamDecorator(
  (data: keyof AuthenticatedUser | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser;
    return data ? user?.[data] : user;
  },
);

export const TenantId = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest();
  return (request.user as AuthenticatedUser)?.tenantId;
});
