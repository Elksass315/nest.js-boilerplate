import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { AppException } from '@/core/errors/app.exception';

import {
  AUTHENTICATED_ROUTE_KEY,
  PUBLIC_ROUTE_KEY,
  REQUIRED_PERMISSIONS_KEY,
  type Permission,
} from '../authorization.constants';
import type { AuthenticatedPrincipal } from '../authorization.types';

/**
 * Global default-deny route policy, registered as an `APP_GUARD` directly after the access-token
 * guard so `request.user` is already hydrated. A route is reachable only when its handler or class
 * declares `RequireAuthenticated`, `RequirePermissions`, or `Public`; anything else is `403
 * FORBIDDEN`. Authenticated or permission metadata at either level wins over `Public`, so `Public`
 * can never weaken a protected route.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  public constructor(private readonly reflector: Reflector) {}

  public canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const authenticated = this.reflector.getAllAndOverride<boolean | undefined>(
      AUTHENTICATED_ROUTE_KEY,
      targets,
    );
    const required = this.reflector.getAllAndOverride<readonly Permission[] | undefined>(
      REQUIRED_PERMISSIONS_KEY,
      targets,
    );
    if (!authenticated && !required) {
      if (this.reflector.getAllAndOverride<boolean | undefined>(PUBLIC_ROUTE_KEY, targets)) {
        return true;
      }
      throw new AppException('FORBIDDEN');
    }

    const principal: AuthenticatedPrincipal | undefined = context
      .switchToHttp()
      .getRequest<Request>().user;
    if (!principal) throw new AppException('UNAUTHORIZED');
    if (required?.some((permission) => !principal.permissions.includes(permission))) {
      throw new AppException('FORBIDDEN');
    }
    return true;
  }
}
