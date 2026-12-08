import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RateLimitGuard } from '../rate-limit/rate-limit.guard.js';
import { EncryptionService } from '../security/encryption.service.js';
import { AccessTokenService } from './access-token.service.js';
import { AuthContextService } from './auth-context.service.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { SessionService } from './session.service.js';
import { TokenLinkService } from './token-link.service.js';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AccessTokenService,
    AuthContextService,
    AuthService,
    SessionService,
    TokenLinkService,
    EncryptionService,
    // Order matters: rate limiting runs before authentication.
    { provide: APP_GUARD, useExisting: RateLimitGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [SessionService, TokenLinkService, EncryptionService],
})
export class AuthModule {}
