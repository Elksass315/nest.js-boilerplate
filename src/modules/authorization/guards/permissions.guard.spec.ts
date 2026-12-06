import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { AppException } from '@/core/errors/app.exception';

import {
  AUTHENTICATED_ROUTE_KEY,
  PUBLIC_ROUTE_KEY,
  REQUIRED_PERMISSIONS_KEY,
} from '../authorization.constants';
import type { AuthenticatedPrincipal } from '../authorization.types';
import { PermissionsGuard } from './permissions.guard';

describe(PermissionsGuard.name, () => {
  const principal: AuthenticatedPrincipal = {
    userId: '7b3f8ed4-73ef-4afe-8703-b10dd32f3820',
    authVersion: 1,
    roleKeys: ['admin'],
    permissions: ['users.read'],
  };

  type Metadata = Partial<Record<string, unknown>>;

  function route(
    handlerMetadata: Metadata,
    classMetadata: Metadata = {},
  ): (user?: AuthenticatedPrincipal) => ExecutionContext {
    const handler = (): undefined => undefined;
    class RouteController {}
    for (const [key, value] of Object.entries(handlerMetadata)) {
      Reflect.defineMetadata(key, value, handler);
    }
    for (const [key, value] of Object.entries(classMetadata)) {
      Reflect.defineMetadata(key, value, RouteController);
    }
    return (user) =>
      ({
        getHandler: () => handler,
        getClass: () => RouteController,
        switchToHttp: () => ({ getRequest: () => ({ user }) }),
      }) as unknown as ExecutionContext;
  }

  function errorCode(action: () => unknown): unknown {
    try {
      action();
    } catch (error) {
      if (!(error instanceof AppException)) throw error;
      return error.getResponse();
    }
    throw new Error('expected the guard to reject the request');
  }

  const guard = new PermissionsGuard(new Reflector());

  it('allows a principal with every required permission', () => {
    const context = route({ [REQUIRED_PERMISSIONS_KEY]: ['users.read'] });

    expect(guard.canActivate(context(principal))).toBe(true);
  });

  it('leaves actual-role policy to the mutation service after a delegated permission passes', () => {
    const context = route({ [REQUIRED_PERMISSIONS_KEY]: ['users.permissions.manage'] });
    const delegatedPrincipal: AuthenticatedPrincipal = {
      ...principal,
      roleKeys: ['admin'],
      permissions: ['users.permissions.manage'],
    };

    expect(guard.canActivate(context(delegatedPrincipal))).toBe(true);
    expect(delegatedPrincipal.roleKeys).not.toContain('super_admin');
  });

  it('rejects a protected route without a principal', () => {
    const context = route({ [AUTHENTICATED_ROUTE_KEY]: true });

    expect(errorCode(() => guard.canActivate(context()))).toEqual({ code: 'UNAUTHORIZED' });
    expect(guard.canActivate(context(principal))).toBe(true);
  });

  it('rejects a principal missing a required permission', () => {
    const context = route({ [REQUIRED_PERMISSIONS_KEY]: ['users.roles.manage'] });

    expect(errorCode(() => guard.canActivate(context(principal)))).toEqual({ code: 'FORBIDDEN' });
  });

  it('allows anonymous and authenticated callers on a handler-level public route', () => {
    const context = route({ [PUBLIC_ROUTE_KEY]: true });

    expect(guard.canActivate(context())).toBe(true);
    expect(guard.canActivate(context(principal))).toBe(true);
  });

  it('allows a route inherited from a class-level public marker', () => {
    const context = route({}, { [PUBLIC_ROUTE_KEY]: true });

    expect(guard.canActivate(context())).toBe(true);
  });

  it('denies a route without any declared access policy by default', () => {
    const context = route({});

    expect(errorCode(() => guard.canActivate(context()))).toEqual({ code: 'FORBIDDEN' });
    expect(errorCode(() => guard.canActivate(context(principal)))).toEqual({ code: 'FORBIDDEN' });
  });

  it('never lets a public marker weaken a protected policy at another level', () => {
    const publicClass = route({ [AUTHENTICATED_ROUTE_KEY]: true }, { [PUBLIC_ROUTE_KEY]: true });
    const publicHandler = route(
      { [PUBLIC_ROUTE_KEY]: true },
      { [REQUIRED_PERMISSIONS_KEY]: ['users.read'] },
    );

    expect(errorCode(() => guard.canActivate(publicClass()))).toEqual({ code: 'UNAUTHORIZED' });
    expect(errorCode(() => guard.canActivate(publicHandler()))).toEqual({ code: 'UNAUTHORIZED' });
  });
});
