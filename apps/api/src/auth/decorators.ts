import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { ModuleKey } from '../tenancy/entitlements.service.js';
import type { AuthContext } from './auth-context.js';

export const IS_PUBLIC = 'cosmospos:isPublic';
export const REQUIRED_PERMISSIONS = 'cosmospos:permissions';

/** Route does not require an access token. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Every listed permission is required (checked against live role data). */
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);

export const REQUIRED_MODULE = 'cosmospos:module';

/** The tenant's plan must include this module (platform administrators are exempt). */
export const RequireModule = (key: ModuleKey) => SetMetadata(REQUIRED_MODULE, key);

export const CurrentAuth = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthContext =>
    ctx.switchToHttp().getRequest<{ auth: AuthContext }>().auth,
);
