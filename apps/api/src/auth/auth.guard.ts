import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AccessTokenService } from './access-token.service.js';
import { AuthContextService } from './auth-context.service.js';
import type { AuthContext } from './auth-context.js';
import { EntitlementsService, type ModuleKey } from '../tenancy/entitlements.service.js';
import { IS_PUBLIC, REQUIRED_MODULE, REQUIRED_PERMISSIONS } from './decorators.js';

/** Global guard: every route requires a valid access token unless marked @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AccessTokenService,
    private readonly contexts: AuthContextService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<Request & { auth?: AuthContext }>();
    const header = req.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) throw new UnauthorizedException('Oturum açmanız gerekiyor.');

    const claims = await this.tokens.verify(token);
    const auth = claims ? await this.contexts.resolve(claims) : null;
    if (!auth) throw new UnauthorizedException('Oturumunuz geçersiz veya süresi dolmuş.');
    req.auth = auth;

    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS, targets);
    if (required?.length && !required.every((p) => auth.permissions.has(p))) {
      throw new ForbiddenException('Bu işlem için yetkiniz yok.');
    }
    const module = this.reflector.getAllAndOverride<ModuleKey>(REQUIRED_MODULE, targets);
    if (module && auth.tenantId) await this.entitlements.assertModule(auth.tenantId, module);
    return true;
  }
}
