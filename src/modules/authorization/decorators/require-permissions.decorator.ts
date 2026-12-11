import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';

import { REQUIRED_PERMISSIONS_KEY, type Permission } from '../authorization.constants';

/** Read by the global `PermissionsGuard`; every listed permission is required. */
export const RequirePermissions = (
  ...permissions: readonly Permission[]
): MethodDecorator & ClassDecorator =>
  applyDecorators(SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions), ApiBearerAuth());
