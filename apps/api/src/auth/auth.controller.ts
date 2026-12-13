import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  acceptInvitationSchema,
  changePasswordSchema,
  loginSchema,
  mfaActivateSchema,
  mfaDisableSchema,
  mfaEnrollConfirmSchema,
  mfaEnrollStartSchema,
  mfaVerifySchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  tokenInspectSchema,
} from '@cosmospos/validation';
import type {
  AuthOptions,
  AuthenticatedResponse,
  InvitationInfo,
  LoginResponse,
  MeResponse,
  MfaEnrollmentComplete,
  MfaEnrollmentStart,
  SessionView,
} from '@cosmospos/types';
import { API_ENV, type ApiEnv } from '../config/env.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import type { AuthContext } from './auth-context.js';
import { AuthService } from './auth.service.js';
import { CurrentAuth, Public } from './decorators.js';
import { REFRESH_COOKIE, SessionService } from './session.service.js';
import type { z } from 'zod';

const MINUTE = 60_000;
/** Header a cross-site form cannot set without a CORS preflight. */
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'cosmospos';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  /**
   * The refresh cookie is SameSite=Strict and path-scoped; endpoints that use
   * it additionally require a custom header and, when present, an allowed
   * Origin. Together these stop cross-site request forgery.
   */
  private assertCookieRequest(req: Request): void {
    if (req.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) {
      throw new ForbiddenException('Geçersiz istek kaynağı.');
    }
    const origin = req.get('origin');
    if (origin && !this.env.CORS_ORIGINS.includes(origin)) {
      throw new ForbiddenException('Geçersiz istek kaynağı.');
    }
  }

  private refreshCookie(req: Request): string | undefined {
    const value = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  @RateLimit(
    { name: 'login-account', limit: 10, windowMs: MINUTE, by: 'ip-email' },
    { name: 'login-ip', limit: 30, windowMs: MINUTE, by: 'ip' },
  )
  @ApiZodBody(loginSchema)
  async login(
    @Body(new ZodPipe(loginSchema)) body: z.infer<typeof loginSchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const result = await this.auth.login(body.email, body.password, meta, body.portal);
    if (result.refreshToken) this.sessions.setCookie(res, result.refreshToken);
    return result.response;
  }

  @Public()
  @Post('mfa/verify')
  @HttpCode(200)
  @RateLimit({ name: 'mfa', limit: 20, windowMs: MINUTE, by: 'ip' })
  @ApiZodBody(mfaVerifySchema)
  async verifyMfa(
    @Body(new ZodPipe(mfaVerifySchema)) body: z.infer<typeof mfaVerifySchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthenticatedResponse> {
    const issued = await this.auth.verifyMfa(body, meta);
    this.sessions.setCookie(res, issued.refreshToken);
    return issued.response;
  }

  @Public()
  @Post('mfa/enroll/start')
  @HttpCode(200)
  @RateLimit({ name: 'mfa', limit: 20, windowMs: MINUTE, by: 'ip' })
  @ApiZodBody(mfaEnrollStartSchema)
  startEnrollment(
    @Body(new ZodPipe(mfaEnrollStartSchema)) body: z.infer<typeof mfaEnrollStartSchema>,
  ): Promise<MfaEnrollmentStart> {
    return this.auth.startEnrollment(body.challengeToken);
  }

  @Public()
  @Post('mfa/enroll/confirm')
  @HttpCode(200)
  @RateLimit({ name: 'mfa', limit: 20, windowMs: MINUTE, by: 'ip' })
  @ApiZodBody(mfaEnrollConfirmSchema)
  async confirmEnrollment(
    @Body(new ZodPipe(mfaEnrollConfirmSchema)) body: z.infer<typeof mfaEnrollConfirmSchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MfaEnrollmentComplete> {
    const { issued, recoveryCodes } = await this.auth.confirmEnrollment(
      body.challengeToken,
      body.code,
      meta,
      body.portal,
    );
    this.sessions.setCookie(res, issued.refreshToken);
    return { ...issued.response, recoveryCodes };
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @RateLimit({ name: 'refresh', limit: 60, windowMs: MINUTE, by: 'ip' })
  async refresh(
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthenticatedResponse> {
    this.assertCookieRequest(req);
    const token = this.refreshCookie(req);
    if (!token) {
      this.sessions.clearCookie(res);
      throw new ForbiddenException('Oturum bulunamadı.');
    }
    try {
      const issued = await this.auth.refresh(token, meta);
      this.sessions.setCookie(res, issued.refreshToken);
      return issued.response;
    } catch (err) {
      this.sessions.clearCookie(res);
      throw err;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    this.assertCookieRequest(req);
    await this.auth.logout(this.refreshCookie(req), meta);
    this.sessions.clearCookie(res);
  }

  @ApiBearerAuth()
  @Post('logout-all')
  @HttpCode(204)
  async logoutAll(
    @CurrentAuth() auth: AuthContext,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logoutAll(auth, meta);
    this.sessions.clearCookie(res);
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentAuth() auth: AuthContext): Promise<MeResponse> {
    return this.auth.me(auth);
  }

  @ApiBearerAuth()
  @Get('sessions')
  listSessions(@CurrentAuth() auth: AuthContext): Promise<SessionView[]> {
    return this.auth.listSessions(auth);
  }

  @ApiBearerAuth()
  @Delete('sessions/:id')
  @HttpCode(204)
  revokeSession(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.auth.revokeSession(auth, id, meta);
  }

  @ApiBearerAuth()
  @Post('password/change')
  @HttpCode(204)
  @ApiZodBody(changePasswordSchema)
  changePassword(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(changePasswordSchema)) body: z.infer<typeof changePasswordSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.auth.changePassword(auth, body, meta);
  }

  @ApiBearerAuth()
  @Post('mfa/setup')
  @HttpCode(200)
  setupMfa(@CurrentAuth() auth: AuthContext): Promise<MfaEnrollmentStart> {
    return this.auth.setupMfa(auth);
  }

  @ApiBearerAuth()
  @Post('mfa/activate')
  @HttpCode(200)
  @ApiZodBody(mfaActivateSchema)
  activateMfa(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(mfaActivateSchema)) body: z.infer<typeof mfaActivateSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<{ recoveryCodes: string[] }> {
    return this.auth.activateMfaForAccount(auth, body.code, meta);
  }

  @ApiBearerAuth()
  @Post('mfa/disable')
  @HttpCode(204)
  @ApiZodBody(mfaDisableSchema)
  disableMfa(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(mfaDisableSchema)) body: z.infer<typeof mfaDisableSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.auth.disableMfa(auth, body.password, body.code, meta);
  }

  @Public()
  @Post('invitations/inspect')
  @HttpCode(200)
  @RateLimit({ name: 'token-links', limit: 20, windowMs: MINUTE, by: 'ip' })
  @ApiZodBody(tokenInspectSchema)
  inspectInvitation(
    @Body(new ZodPipe(tokenInspectSchema)) body: z.infer<typeof tokenInspectSchema>,
  ): Promise<InvitationInfo> {
    return this.auth.inspectInvitation(body.token);
  }

  @Public()
  @Post('invitations/accept')
  @HttpCode(204)
  @RateLimit({ name: 'token-links', limit: 20, windowMs: MINUTE, by: 'ip' })
  @ApiZodBody(acceptInvitationSchema)
  acceptInvitation(
    @Body(new ZodPipe(acceptInvitationSchema)) body: z.infer<typeof acceptInvitationSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.auth.acceptInvitation(body, meta);
  }

  @Public()
  @Get('options')
  options(): AuthOptions {
    return this.auth.options();
  }

  @Public()
  @Post('password/forgot')
  @HttpCode(204)
  @RateLimit(
    { name: 'password-forgot', limit: 5, windowMs: 15 * MINUTE, by: 'ip-email' },
    { name: 'token-links', limit: 20, windowMs: MINUTE, by: 'ip' },
  )
  @ApiZodBody(forgotPasswordSchema)
  forgotPassword(
    @Body(new ZodPipe(forgotPasswordSchema)) body: z.infer<typeof forgotPasswordSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.auth.forgotPassword(body.email, meta);
  }

  @Public()
  @Post('password/reset')
  @HttpCode(204)
  @RateLimit({ name: 'token-links', limit: 20, windowMs: MINUTE, by: 'ip' })
  @ApiZodBody(resetPasswordSchema)
  resetPassword(
    @Body(new ZodPipe(resetPasswordSchema)) body: z.infer<typeof resetPasswordSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.auth.resetPassword(body, meta);
  }
}
