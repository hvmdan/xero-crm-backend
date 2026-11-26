import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ADMIN_ROLES, PERMISSIONS_KEY, ROLES_KEY } from '../decorators/access.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

@Injectable()
export class RbacGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredRoles?.length && !requiredPermissions?.length) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser | undefined;
    if (!user) throw new UnauthorizedException('Authentication required.');

    const roles = user.roles ?? [];
    const isAdmin = roles.some((role) => ADMIN_ROLES.includes(role));
    if (isAdmin) return true;

    if (requiredRoles?.length && !requiredRoles.some((role) => roles.includes(role))) {
      throw new ForbiddenException('Your role does not grant access to this resource.');
    }

    const permissions = user.permissions ?? [];
    const hasWildcard = permissions.includes('*') || permissions.includes('*:*');
    if (
      requiredPermissions?.length &&
      !hasWildcard &&
      !requiredPermissions.every((permission) =>
        permissions.includes(permission) || permissions.includes(permission.split(':')[0] + ':*'),
      )
    ) {
      throw new ForbiddenException(
        `Missing required permission: ${requiredPermissions.join(', ')}`,
      );
    }

    return true;
  }
}
