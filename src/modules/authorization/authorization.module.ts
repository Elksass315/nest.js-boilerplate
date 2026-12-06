import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthorizationController } from './authorization.controller';
import { AuthorizationRepository } from './authorization.repository';
import { AuthorizationService } from './authorization.service';
import { PermissionsGuard } from './guards/permissions.guard';
import { PrincipalCacheService } from './principal-cache.service';
import { PermissionEntity } from './entities/permission.entity';
import { RolePermissionEntity } from './entities/role-permission.entity';
import { RoleEntity } from './entities/role.entity';
import { UserPermissionOverrideEntity } from './entities/user-permission-override.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      RoleEntity,
      PermissionEntity,
      RolePermissionEntity,
      UserPermissionOverrideEntity,
    ]),
  ],
  controllers: [AuthorizationController],
  providers: [
    AuthorizationService,
    AuthorizationRepository,
    PermissionsGuard,
    PrincipalCacheService,
  ],
  exports: [AuthorizationService, PermissionsGuard, PrincipalCacheService],
})
export class AuthorizationModule {}
