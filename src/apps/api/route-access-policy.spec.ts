import {
  RequestMethod,
  VERSION_NEUTRAL,
  type DynamicModule,
  type ExecutionContext,
  type ForwardReference,
  type Provider,
  type Type,
} from '@nestjs/common';
import {
  METHOD_METADATA,
  MODULE_METADATA,
  PATH_METADATA,
  VERSION_METADATA,
} from '@nestjs/common/constants';
import { APP_GUARD, MetadataScanner, Reflector } from '@nestjs/core';

import { AppException } from '@/core/errors/app.exception';
import { AuthModule } from '@/modules/auth';
import { AccessTokenGuard } from '@/modules/auth/guards/access-token.guard';
import { PermissionsGuard } from '@/modules/authorization';
import {
  AUTHENTICATED_ROUTE_KEY,
  PUBLIC_ROUTE_KEY,
  REQUIRED_PERMISSIONS_KEY,
} from '@/modules/authorization/authorization.constants';

import { AppModule } from './app.module';

type ModuleImport = Type<unknown> | DynamicModule | ForwardReference | Promise<DynamicModule>;
type Controller = Type<unknown>;

interface RegisteredRoute {
  readonly route: string;
  readonly controller: Controller;
  readonly handler: ReturnType<ExecutionContext['getHandler']>;
}

/**
 * Intentionally anonymous routes. Adding a route here is a security decision: it must also carry
 * `@Public()` and be justified in its module documentation. Routes of optional capabilities are
 * simply absent from generated profiles that omit them.
 */
const PUBLIC_ROUTES = [
  'GET /health/live',
  'GET /health/ready',
  'POST /v1/auth/register',
  'POST /v1/auth/verification/resend',
  'POST /v1/auth/verification/confirm',
  'POST /v1/auth/login',
  'POST /v1/auth/login/two-step',
  'POST /v1/auth/refresh',
  'POST /v1/auth/forgot-password',
  'POST /v1/auth/reset-password',
  'GET /v1/files/public/:publicId',
  'POST /v1/team/invitations/accept',
  'OPTIONS /v1/users/me/avatar/uploads',
];

const reflector = new Reflector();

function isForwardReference(value: ModuleImport): value is ForwardReference {
  return typeof value === 'object' && 'forwardRef' in value;
}

function moduleArray<T>(target: object, key: string): T[] {
  const value: unknown = Reflect.getMetadata(key, target);
  return Array.isArray(value) ? (value as T[]) : [];
}

/**
 * Walks the module graph of the API application without instantiating any provider, so no
 * PostgreSQL or Redis connection is needed. Asynchronous dynamic modules (for example
 * `ConfigModule.forRoot`) are awaited for their static definition only.
 */
async function collectControllers(root: Type<unknown>): Promise<Controller[]> {
  const visited = new Set<unknown>();
  const controllers = new Set<Controller>();
  const visit = async (entry: ModuleImport): Promise<void> => {
    const awaited = entry instanceof Promise ? await entry : entry;
    const resolved = isForwardReference(awaited)
      ? (awaited.forwardRef() as Type<unknown> | DynamicModule)
      : awaited;
    if (visited.has(resolved)) return;
    visited.add(resolved);
    if (typeof resolved === 'function') {
      moduleArray<Controller>(resolved, MODULE_METADATA.CONTROLLERS).forEach((controller) =>
        controllers.add(controller),
      );
      for (const child of moduleArray<ModuleImport>(resolved, MODULE_METADATA.IMPORTS)) {
        await visit(child);
      }
      return;
    }
    (resolved.controllers ?? []).forEach((controller) => controllers.add(controller));
    for (const child of resolved.imports ?? []) await visit(child);
    await visit(resolved.module);
  };
  await visit(root);
  return [...controllers];
}

function paths(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  return [typeof value === 'string' ? value : '/'];
}

function versionSegment(controller: Controller, handler: object): string {
  const version: unknown =
    Reflect.getMetadata(VERSION_METADATA, handler) ??
    Reflect.getMetadata(VERSION_METADATA, controller);
  if (typeof version === 'string') return `v${version}`;
  if (version === undefined || version === VERSION_NEUTRAL) return '';
  throw new Error('unsupported controller version metadata');
}

function collectRoutes(controllers: readonly Controller[]): RegisteredRoute[] {
  const scanner = new MetadataScanner();
  return controllers.flatMap((controller) => {
    const prototype: object = controller.prototype;
    return scanner.getAllMethodNames(prototype).flatMap((name) => {
      const handler: unknown = Reflect.get(prototype, name);
      if (typeof handler !== 'function') return [];
      const methodPath: unknown = Reflect.getMetadata(PATH_METADATA, handler);
      const methodValue: unknown = Reflect.getMetadata(METHOD_METADATA, handler);
      if (methodPath === undefined || typeof methodValue !== 'number') return [];
      const method = RequestMethod[methodValue] ?? String(methodValue);
      return paths(Reflect.getMetadata(PATH_METADATA, controller)).flatMap((controllerPath) =>
        paths(methodPath).map((routePath) => {
          const segments = [versionSegment(controller, handler), controllerPath, routePath]
            .flatMap((segment) => segment.split('/'))
            .filter(Boolean);
          return {
            route: `${method} /${segments.join('/')}`,
            controller,
            handler,
          };
        }),
      );
    });
  });
}

function policyOf({ controller, handler }: RegisteredRoute): string | undefined {
  const targets = [handler, controller];
  const permissions = reflector.getAllAndOverride<readonly string[] | undefined>(
    REQUIRED_PERMISSIONS_KEY,
    targets,
  );
  if (permissions) return `permissions:${permissions.join(',')}`;
  if (reflector.getAllAndOverride<boolean | undefined>(AUTHENTICATED_ROUTE_KEY, targets)) {
    return 'authenticated';
  }
  if (reflector.getAllAndOverride<boolean | undefined>(PUBLIC_ROUTE_KEY, targets)) return 'public';
  return undefined;
}

function anonymousContext({ controller, handler }: RegisteredRoute): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user: undefined }) }),
  } as unknown as ExecutionContext;
}

describe('API route access policies', () => {
  let controllers: Controller[] = [];
  let routes: RegisteredRoute[] = [];

  beforeAll(async () => {
    controllers = await collectControllers(AppModule);
    routes = collectRoutes(controllers);
  });

  it('discovers the routes of every API controller', () => {
    const discovered = routes.map(({ route }) => route);

    expect(new Set(routes.map(({ controller }) => controller))).toEqual(new Set(controllers));
    expect(new Set(discovered).size).toBe(discovered.length);
    expect(discovered).toEqual(
      expect.arrayContaining([
        'GET /health/live',
        'POST /v1/auth/login',
        'GET /v1/sessions',
        'GET /v1/authorization/roles',
        'GET /v1/users/me',
        'GET /v1/users/me/security-audits',
      ]),
    );
  });

  it('declares an explicit access policy on every route', () => {
    const undeclared = routes.filter((route) => policyOf(route) === undefined);

    expect(undeclared.map(({ route }) => route)).toEqual([]);
  });

  it('does not combine Public with an authenticated or permission policy', () => {
    const ambiguous = routes.filter(
      (route) =>
        policyOf(route) !== 'public' &&
        reflector.getAllAndOverride<boolean | undefined>(PUBLIC_ROUTE_KEY, [
          route.handler,
          route.controller,
        ]),
    );

    expect(ambiguous.map(({ route }) => route)).toEqual([]);
  });

  it('keeps anonymous access limited to the reviewed public routes', () => {
    // A subset check, so generated profiles that omit optional modules keep passing.
    const unreviewed = routes
      .filter((route) => policyOf(route) === 'public')
      .map(({ route }) => route)
      .filter((route) => !PUBLIC_ROUTES.includes(route));

    expect(unreviewed).toEqual([]);
  });

  it('lets the global guard admit only public routes for anonymous callers', () => {
    const guard = new PermissionsGuard(reflector);
    for (const route of routes) {
      const context = anonymousContext(route);
      if (policyOf(route) === 'public') {
        expect(guard.canActivate(context)).toBe(true);
      } else {
        expect(() => guard.canActivate(context)).toThrow(AppException);
      }
    }
  });

  it('registers the default-deny guard globally after the access-token guard', () => {
    const globalGuards = moduleArray<Provider>(AuthModule, MODULE_METADATA.PROVIDERS)
      .filter(
        (provider): provider is { provide: typeof APP_GUARD; useClass: Type<unknown> } =>
          typeof provider === 'object' && provider.provide === APP_GUARD && 'useClass' in provider,
      )
      .map(({ useClass }) => useClass);

    expect(globalGuards).toEqual([AccessTokenGuard, PermissionsGuard]);
    expect(moduleArray<ModuleImport>(AppModule, MODULE_METADATA.IMPORTS).includes(AuthModule)).toBe(
      true,
    );
  });
});
