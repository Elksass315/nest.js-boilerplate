import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';

import { AUTHENTICATED_ROUTE_KEY } from '../authorization.constants';

/** Read by the global `PermissionsGuard`; anonymous requests receive `401 UNAUTHORIZED`. */
export const RequireAuthenticated = (): MethodDecorator & ClassDecorator =>
  applyDecorators(SetMetadata(AUTHENTICATED_ROUTE_KEY, true), ApiBearerAuth());
