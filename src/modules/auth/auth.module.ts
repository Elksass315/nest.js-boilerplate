import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthorizationModule, PermissionsGuard } from '@/modules/authorization';
import { UsersModule } from '@/modules/users';
import { MailModule } from '@/modules/mail';

import { AuthController } from './auth.controller';
import { AuthCryptoService } from './auth-crypto.service';
import { AuthRepository } from './auth.repository';
import { AuthService } from './auth.service';
import { AuthActionTokenEntity } from './entities/auth-action-token.entity';
import { AuthEmailVerificationCodeEntity } from './entities/auth-email-verification-code.entity';
import { AuthRefreshTokenEntity } from './entities/auth-refresh-token.entity';
import { AuthRecoveryCodeEntity } from './entities/auth-recovery-code.entity';
import { AuthSessionEntity } from './entities/auth-session.entity';
import { AuthTwoStepChallengeEntity } from './entities/auth-two-step-challenge.entity';
import { AccessTokenGuard } from './guards/access-token.guard';
import { SessionsController } from './sessions.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AuthSessionEntity,
      AuthRefreshTokenEntity,
      AuthActionTokenEntity,
      AuthEmailVerificationCodeEntity,
      AuthTwoStepChallengeEntity,
      AuthRecoveryCodeEntity,
    ]),
    AuthorizationModule,
    UsersModule,
    MailModule,
  ],
  controllers: [AuthController, SessionsController],
  providers: [
    AuthService,
    AuthRepository,
    AuthCryptoService,
    // Order matters: Nest runs global guards in registration order. The access-token guard must
    // hydrate request.user before the default-deny PermissionsGuard evaluates the route policy.
    { provide: APP_GUARD, useClass: AccessTokenGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
  exports: [AuthService],
})
export class AuthModule {}
