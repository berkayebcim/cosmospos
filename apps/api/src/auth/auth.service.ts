import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  AuthOptions,
  InvitationInfo,
  LoginResponse,
  MeResponse,
  MfaEnrollmentStart,
  SessionView,
} from '@cosmospos/types';
import { BRAND, isStaffOnly, PORTAL_ENTRY_PERMISSION, type StaffPortal } from '@cosmospos/shared';
import { AuditService } from '../audit/audit.service.js';
import type { RequestMeta } from '../common/request-meta.js';
import { EntitlementsService } from '../tenancy/entitlements.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { EncryptionService } from '../security/encryption.service.js';
import { dummyVerify, hashSecret, needsRehash, verifySecret } from '../security/password.js';
import { sha256Hex } from '../security/tokens.js';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  otpauthUri,
  verifyTotp,
} from '../security/totp.js';
import type { AuthContext } from './auth-context.js';
import { SessionService, type IssuedSession } from './session.service.js';
import { MailService } from '../mail/mail.service.js';
import { MFA_CHALLENGE_TTL_MS, TokenLinkService } from './token-link.service.js';

export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;

const INVALID_LOGIN = 'E-posta veya şifre hatalı ya da hesap geçici olarak kilitli.';
const INVALID_CODE = 'Doğrulama kodu hatalı veya süresi dolmuş.';
const INVALID_LINK = 'Bağlantı geçersiz veya süresi dolmuş.';

type LoginResult = { response: LoginResponse; refreshToken?: string };
type RefreshOutcome =
  | { kind: 'ok'; issued: IssuedSession }
  | { kind: 'invalid' }
  | { kind: 'reuse'; familyId: string; userId: string; tenantId: string | null }
  | { kind: 'suspended' };

function tenantBlocked(tenant: { status: string; deletedAt: Date | null } | null): boolean {
  return (
    !!tenant &&
    (tenant.deletedAt !== null || tenant.status === 'suspended' || tenant.status === 'inactive')
  );
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly links: TokenLinkService,
    private readonly audit: AuditService,
    private readonly encryption: EncryptionService,
    private readonly entitlements: EntitlementsService,
    private readonly mail: MailService,
  ) {}

  // ---------------------------------------------------------------- login ---

  async login(
    email: string,
    password: string,
    meta: RequestMeta,
    portal: StaffPortal = 'management',
  ): Promise<LoginResult> {
    const user = await this.prisma.withSystem((tx) =>
      tx.user.findUnique({ where: { email }, include: { tenant: true } }),
    );

    if (!user || !user.passwordHash || user.deletedAt || user.status !== 'active') {
      await dummyVerify(password);
      await this.audit.recordSystem({
        tenantId: user?.tenantId ?? null,
        action: 'auth.login_failed',
        entityType: 'user',
        entityId: user?.id ?? null,
        after: { reason: user ? 'not_active' : 'unknown_email' },
        meta,
      });
      throw new UnauthorizedException(INVALID_LOGIN);
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await dummyVerify(password);
      await this.audit.recordSystem({
        tenantId: user.tenantId,
        actorUserId: user.id,
        action: 'auth.login_blocked',
        entityType: 'user',
        entityId: user.id,
        after: { reason: 'locked' },
        meta,
      });
      throw new UnauthorizedException(INVALID_LOGIN);
    }

    if (!(await verifySecret(user.passwordHash, password))) {
      await this.prisma.withSystem(async (tx) => {
        const failed = user.failedLoginCount + 1;
        const lock = failed >= MAX_FAILED_LOGINS;
        await tx.user.update({
          where: { id: user.id },
          data: {
            failedLoginCount: lock ? 0 : failed,
            lockedUntil: lock ? new Date(Date.now() + LOCKOUT_MS) : user.lockedUntil,
          },
        });
        await this.audit.record(tx, {
          tenantId: user.tenantId,
          actorUserId: user.id,
          action: lock ? 'auth.account_locked' : 'auth.login_failed',
          entityType: 'user',
          entityId: user.id,
          after: { reason: 'bad_password', failedCount: failed },
          meta,
        });
      });
      throw new UnauthorizedException(INVALID_LOGIN);
    }

    // Correct password from here on.
    if (tenantBlocked(user.tenant)) {
      await this.audit.recordSystem({
        tenantId: user.tenantId,
        actorUserId: user.id,
        action: 'auth.login_blocked',
        entityType: 'user',
        entityId: user.id,
        after: { reason: 'tenant_suspended' },
        meta,
      });
      throw new ForbiddenException(
        'İşletme hesabı askıya alınmış. Lütfen CosmosPos destek ile iletişime geçin.',
      );
    }

    return this.prisma.withSystem(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: 0,
          lockedUntil: null,
          // Transparent upgrade if the hashing profile was raised.
          ...(needsRehash(user.passwordHash!) ? { passwordHash: await hashSecret(password) } : {}),
        },
      });

      await this.assertPortal(tx, user, portal);
      const mfaRequired = user.mfaEnabledAt !== null || user.tenantId === null;
      if (mfaRequired) {
        const { token } = await this.links.issue(tx, {
          userId: user.id,
          type: 'mfa_challenge',
          ttlMs: MFA_CHALLENGE_TTL_MS,
        });
        return {
          response: {
            status: user.mfaEnabledAt ? 'mfa_required' : 'mfa_enrollment_required',
            challengeToken: token,
          },
        };
      }
      const issued = await this.completeLogin(tx, user, meta, 'password', portal);
      return { response: issued.response, refreshToken: issued.refreshToken };
    });
  }

  private async completeLogin(
    tx: Tx,
    user: { id: string; tenantId: string | null },
    meta: RequestMeta,
    method: string,
    portal: StaffPortal,
  ): Promise<IssuedSession> {
    await this.assertPortal(tx, user, portal);
    await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const issued = await this.sessions.issue(tx, user, meta, undefined, portal);
    await this.audit.record(tx, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'auth.login',
      entityType: 'session',
      entityId: issued.sessionId,
      after: { method, portal },
      meta,
    });
    return issued;
  }

  /**
   * Staff logins are separate: the waiter and kitchen screens need the matching
   * permission, and accounts that only hold staff permissions cannot open the
   * management panel. Checked after the password, so nothing leaks before it.
   */
  private async assertPortal(
    tx: Tx,
    user: { id: string; tenantId: string | null },
    portal: StaffPortal,
  ): Promise<void> {
    if (portal !== 'management' && user.tenantId === null) {
      throw new ForbiddenException('Platform yöneticileri yalnızca yönetim girişini kullanır.');
    }
    if (user.tenantId === null) return;
    const roles = await tx.userRole.findMany({
      where: { userId: user.id },
      select: {
        role: { select: { permissions: { select: { permission: { select: { key: true } } } } } },
      },
    });
    const perms = new Set(roles.flatMap((r) => r.role.permissions.map((p) => p.permission.key)));
    if (portal === 'management') {
      if (isStaffOnly(perms)) {
        const where = perms.has(PORTAL_ENTRY_PERMISSION.waiter) ? 'garson' : 'mutfak';
        throw new ForbiddenException(
          `Bu hesap ${where} hesabıdır. Lütfen ${where} girişini kullanın.`,
        );
      }
      return;
    }
    if (!perms.has(PORTAL_ENTRY_PERMISSION[portal])) {
      throw new ForbiddenException(
        portal === 'waiter'
          ? 'Bu hesabın garson ekranı yetkisi yok.'
          : 'Bu hesabın mutfak ekranı yetkisi yok.',
      );
    }
  }

  // ------------------------------------------------------------------ MFA ---

  /** Loads an MFA challenge; a wrong code burns one of its attempts. */
  private async loadChallenge(tx: Tx, challengeToken: string) {
    const challenge = await this.links.findValid(tx, challengeToken, 'mfa_challenge');
    if (!challenge || challenge.user.status !== 'active' || challenge.user.deletedAt) return null;
    if (tenantBlocked(challenge.user.tenant)) return null;
    return challenge;
  }

  private async burnAttempt(challengeId: string): Promise<void> {
    await this.prisma.withSystem((tx) =>
      tx.authToken.update({ where: { id: challengeId }, data: { attempts: { increment: 1 } } }),
    );
  }

  async verifyMfa(
    input: { challengeToken: string; code?: string; recoveryCode?: string; portal?: StaffPortal },
    meta: RequestMeta,
  ): Promise<IssuedSession> {
    const outcome = await this.prisma.withSystem(async (tx) => {
      const challenge = await this.loadChallenge(tx, input.challengeToken);
      if (!challenge || !challenge.user.mfaEnabledAt || !challenge.user.mfaSecretEncrypted) {
        return { kind: 'invalid' as const };
      }
      const user = challenge.user;
      let update: { mfaLastTotpStep?: number; mfaRecoveryCodeHashes?: string[] } | null = null;
      if (input.code) {
        const secret = this.encryption.decrypt(user.mfaSecretEncrypted!, `mfa:${user.id}`);
        const step = verifyTotp(secret, input.code, { lastUsedStep: user.mfaLastTotpStep });
        if (step !== null) update = { mfaLastTotpStep: step };
      } else if (input.recoveryCode) {
        const hash = sha256Hex(normalizeRecoveryCode(input.recoveryCode));
        if (user.mfaRecoveryCodeHashes.includes(hash)) {
          update = { mfaRecoveryCodeHashes: user.mfaRecoveryCodeHashes.filter((h) => h !== hash) };
        }
      }
      if (!update) return { kind: 'wrong' as const, challengeId: challenge.id, user };
      if (!(await this.links.consume(tx, challenge.id))) return { kind: 'invalid' as const };
      await tx.user.update({ where: { id: user.id }, data: update });
      const issued = await this.completeLogin(
        tx,
        user,
        meta,
        input.code ? 'password+totp' : 'password+recovery_code',
        input.portal ?? 'management',
      );
      return { kind: 'ok' as const, issued };
    });

    if (outcome.kind === 'ok') return outcome.issued;
    if (outcome.kind === 'wrong') {
      await this.burnAttempt(outcome.challengeId);
      await this.audit.recordSystem({
        tenantId: outcome.user.tenantId,
        actorUserId: outcome.user.id,
        action: 'auth.mfa_failed',
        entityType: 'user',
        entityId: outcome.user.id,
        meta,
      });
    }
    throw new UnauthorizedException(INVALID_CODE);
  }

  /** First-login enrollment (required for platform administrators). */
  async startEnrollment(challengeToken: string): Promise<MfaEnrollmentStart> {
    return this.prisma.withSystem(async (tx) => {
      const challenge = await this.loadChallenge(tx, challengeToken);
      if (!challenge || challenge.user.mfaEnabledAt) throw new UnauthorizedException(INVALID_LINK);
      return this.prepareSecret(tx, challenge.user);
    });
  }

  async confirmEnrollment(
    challengeToken: string,
    code: string,
    meta: RequestMeta,
    portal: StaffPortal = 'management',
  ): Promise<{ issued: IssuedSession; recoveryCodes: string[] }> {
    const outcome = await this.prisma.withSystem(async (tx) => {
      const challenge = await this.loadChallenge(tx, challengeToken);
      if (!challenge || challenge.user.mfaEnabledAt || !challenge.user.mfaSecretEncrypted) {
        return { kind: 'invalid' as const };
      }
      const recoveryCodes = await this.activateMfa(tx, challenge.user, code, meta);
      if (!recoveryCodes) return { kind: 'wrong' as const, challengeId: challenge.id };
      if (!(await this.links.consume(tx, challenge.id))) return { kind: 'invalid' as const };
      const issued = await this.completeLogin(
        tx,
        challenge.user,
        meta,
        'password+totp_enrollment',
        portal,
      );
      return { kind: 'ok' as const, issued, recoveryCodes };
    });
    if (outcome.kind === 'ok')
      return { issued: outcome.issued, recoveryCodes: outcome.recoveryCodes };
    if (outcome.kind === 'wrong') await this.burnAttempt(outcome.challengeId);
    throw new UnauthorizedException(INVALID_CODE);
  }

  /** Self-service setup from the account page (optional for restaurant users). */
  async setupMfa(auth: AuthContext): Promise<MfaEnrollmentStart> {
    return this.prisma.withSystem(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: auth.userId } });
      if (user.mfaEnabledAt) throw new BadRequestException('İki adımlı doğrulama zaten etkin.');
      return this.prepareSecret(tx, user);
    });
  }

  async activateMfaForAccount(
    auth: AuthContext,
    code: string,
    meta: RequestMeta,
  ): Promise<{ recoveryCodes: string[] }> {
    const codes = await this.prisma.withSystem(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: auth.userId } });
      if (user.mfaEnabledAt) throw new BadRequestException('İki adımlı doğrulama zaten etkin.');
      if (!user.mfaSecretEncrypted) throw new BadRequestException('Önce kurulumu başlatın.');
      return this.activateMfa(tx, user, code, meta);
    });
    if (!codes) throw new BadRequestException(INVALID_CODE);
    return { recoveryCodes: codes };
  }

  async disableMfa(auth: AuthContext, password: string, code: string, meta: RequestMeta) {
    if (auth.isPlatformAdmin) {
      throw new ForbiddenException('Platform yöneticileri için iki adımlı doğrulama zorunludur.');
    }
    await this.prisma.withSystem(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: auth.userId } });
      if (!user.mfaEnabledAt || !user.mfaSecretEncrypted || !user.passwordHash) {
        throw new BadRequestException('İki adımlı doğrulama etkin değil.');
      }
      const secret = this.encryption.decrypt(user.mfaSecretEncrypted, `mfa:${user.id}`);
      const okPassword = await verifySecret(user.passwordHash, password);
      const step = verifyTotp(secret, code, { lastUsedStep: user.mfaLastTotpStep });
      if (!okPassword || step === null)
        throw new BadRequestException('Şifre veya doğrulama kodu hatalı.');
      await tx.user.update({
        where: { id: user.id },
        data: {
          mfaEnabledAt: null,
          mfaSecretEncrypted: null,
          mfaLastTotpStep: null,
          mfaRecoveryCodeHashes: [],
        },
      });
      await this.audit.record(tx, {
        tenantId: user.tenantId,
        actorUserId: user.id,
        action: 'auth.mfa_disabled',
        entityType: 'user',
        entityId: user.id,
        meta,
      });
    });
  }

  private async prepareSecret(
    tx: Tx,
    user: { id: string; email: string },
  ): Promise<MfaEnrollmentStart> {
    const secret = generateTotpSecret();
    await tx.user.update({
      where: { id: user.id },
      data: { mfaSecretEncrypted: this.encryption.encrypt(secret, `mfa:${user.id}`) },
    });
    return { secret, otpauthUri: otpauthUri(secret, user.email, BRAND.productName) };
  }

  /** Verifies the first code against the pending secret and enables MFA. */
  private async activateMfa(
    tx: Tx,
    user: { id: string; tenantId: string | null; mfaSecretEncrypted: Uint8Array | null },
    code: string,
    meta: RequestMeta,
  ): Promise<string[] | null> {
    const secret = this.encryption.decrypt(user.mfaSecretEncrypted!, `mfa:${user.id}`);
    const step = verifyTotp(secret, code);
    if (step === null) return null;
    const recoveryCodes = generateRecoveryCodes();
    await tx.user.update({
      where: { id: user.id },
      data: {
        mfaEnabledAt: new Date(),
        mfaLastTotpStep: step,
        mfaRecoveryCodeHashes: recoveryCodes.map((c) => sha256Hex(normalizeRecoveryCode(c))),
      },
    });
    await this.audit.record(tx, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'auth.mfa_enabled',
      entityType: 'user',
      entityId: user.id,
      meta,
    });
    return recoveryCodes;
  }

  // -------------------------------------------------------------- refresh ---

  async refresh(refreshToken: string, meta: RequestMeta): Promise<IssuedSession> {
    const outcome: RefreshOutcome = await this.prisma.withSystem(async (tx) => {
      const session = await tx.session.findUnique({
        where: { refreshTokenHash: sha256Hex(refreshToken) },
        include: { user: { include: { tenant: true } } },
      });
      if (!session) return { kind: 'invalid' };
      if (session.revokedAt) {
        return session.revokedReason === 'rotated'
          ? {
              kind: 'reuse',
              familyId: session.familyId,
              userId: session.userId,
              tenantId: session.user.tenantId,
            }
          : { kind: 'invalid' };
      }
      if (session.expiresAt <= new Date()) return { kind: 'invalid' };
      const user = session.user;
      if (user.status !== 'active' || user.deletedAt) return { kind: 'invalid' };
      if (tenantBlocked(user.tenant)) return { kind: 'suspended' };

      // Conditional update: two concurrent refreshes cannot both win.
      const rotated = await tx.session.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'rotated', lastUsedAt: new Date() },
      });
      if (rotated.count !== 1) return { kind: 'invalid' };
      const issued = await this.sessions.issue(
        tx,
        user,
        meta,
        session.familyId,
        session.portal as StaffPortal,
      );
      await tx.session.update({
        where: { id: session.id },
        data: { replacedById: issued.sessionId },
      });
      return { kind: 'ok', issued };
    });

    switch (outcome.kind) {
      case 'ok':
        return outcome.issued;
      case 'reuse':
        // A rotated token was presented again: assume theft, end the whole family.
        await this.prisma.withSystem(async (tx) => {
          await tx.session.updateMany({
            where: { familyId: outcome.familyId, revokedAt: null },
            data: { revokedAt: new Date(), revokedReason: 'reuse_detected' },
          });
          await this.audit.record(tx, {
            tenantId: outcome.tenantId,
            actorUserId: outcome.userId,
            action: 'auth.refresh_reuse_detected',
            entityType: 'session_family',
            entityId: outcome.familyId,
            meta,
          });
        });
        throw new UnauthorizedException(
          'Oturum güvenlik nedeniyle sonlandırıldı. Lütfen tekrar giriş yapın.',
        );
      case 'suspended':
        throw new ForbiddenException('İşletme hesabı askıya alınmış.');
      default:
        throw new UnauthorizedException('Oturumunuzun süresi doldu. Lütfen tekrar giriş yapın.');
    }
  }

  async logout(refreshToken: string | undefined, meta: RequestMeta): Promise<void> {
    if (!refreshToken) return;
    await this.prisma.withSystem(async (tx) => {
      const session = await tx.session.findUnique({
        where: { refreshTokenHash: sha256Hex(refreshToken) },
        include: { user: { select: { tenantId: true } } },
      });
      if (!session || session.revokedAt) return;
      await tx.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date(), revokedReason: 'logout' },
      });
      await this.audit.record(tx, {
        tenantId: session.user.tenantId,
        actorUserId: session.userId,
        action: 'auth.logout',
        entityType: 'session',
        entityId: session.id,
        meta,
      });
    });
  }

  async logoutAll(auth: AuthContext, meta: RequestMeta): Promise<number> {
    return this.prisma.withSystem(async (tx) => {
      const count = await this.sessions.revokeAllForUser(tx, auth.userId, 'logout_all');
      await this.audit.record(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: 'auth.logout_all',
        entityType: 'user',
        entityId: auth.userId,
        after: { revoked: count },
        meta,
      });
      return count;
    });
  }

  async listSessions(auth: AuthContext): Promise<SessionView[]> {
    const rows = await this.prisma.withSystem((tx) =>
      tx.session.findMany({
        where: { userId: auth.userId, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      }),
    );
    return rows.map((s) => ({
      id: s.id,
      userAgent: s.userAgent,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt.toISOString(),
      lastUsedAt: s.lastUsedAt?.toISOString() ?? null,
      expiresAt: s.expiresAt.toISOString(),
      current: s.id === auth.sessionId,
    }));
  }

  async revokeSession(auth: AuthContext, sessionId: string, meta: RequestMeta): Promise<void> {
    await this.prisma.withSystem(async (tx) => {
      const result = await tx.session.updateMany({
        where: { id: sessionId, userId: auth.userId, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'revoked_by_user' },
      });
      if (result.count === 0) throw new BadRequestException('Oturum bulunamadı.');
      await this.audit.record(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: 'auth.session_revoked',
        entityType: 'session',
        entityId: sessionId,
        meta,
      });
    });
  }

  // ----------------------------------------------------- invite & passwords ---

  async inspectInvitation(token: string): Promise<InvitationInfo> {
    const found = await this.prisma.withSystem((tx) =>
      this.links.findValid(tx, token, 'invitation'),
    );
    if (!found || found.user.status !== 'invited') throw new BadRequestException(INVALID_LINK);
    return {
      email: found.user.email,
      fullName: found.user.fullName,
      tenantName: found.user.tenant?.name ?? null,
      expiresAt: found.expiresAt.toISOString(),
    };
  }

  async acceptInvitation(
    input: { token: string; password: string; fullName?: string },
    meta: RequestMeta,
  ): Promise<void> {
    const passwordHash = await hashSecret(input.password);
    await this.prisma.withSystem(async (tx) => {
      const found = await this.links.findValid(tx, input.token, 'invitation');
      if (!found || found.user.status !== 'invited' || found.user.deletedAt) {
        throw new BadRequestException(INVALID_LINK);
      }
      if (tenantBlocked(found.user.tenant))
        throw new ForbiddenException('İşletme hesabı askıya alınmış.');
      if (!(await this.links.consume(tx, found.id))) throw new BadRequestException(INVALID_LINK);
      const now = new Date();
      await tx.user.update({
        where: { id: found.userId },
        data: {
          passwordHash,
          passwordChangedAt: now,
          status: 'active',
          emailVerifiedAt: now,
          failedLoginCount: 0,
          lockedUntil: null,
          ...(input.fullName ? { fullName: input.fullName } : {}),
        },
      });
      await this.audit.record(tx, {
        tenantId: found.user.tenantId,
        actorUserId: found.userId,
        action: 'auth.invitation_accepted',
        entityType: 'user',
        entityId: found.userId,
        meta,
      });
    });
  }

  /**
   * Self-service reset link by e-mail. The answer is the same whether or not the address
   * exists, and the mail goes out in the background so timing does not tell either.
   */
  forgotPassword(email: string, meta: RequestMeta): Promise<void> {
    if (!this.mail.enabled) return Promise.resolve();
    const run = async () => {
      const link = await this.prisma.withSystem(async (tx) => {
        const user = await tx.user.findUnique({ where: { email }, include: { tenant: true } });
        if (!user || user.status !== 'active' || user.deletedAt) return null;
        if (user.tenant && (user.tenant.status === 'suspended' || user.tenant.deletedAt)) {
          return null;
        }
        const issued = await this.links.issueLink(tx, { userId: user.id, type: 'password_reset' });
        await this.audit.record(tx, {
          tenantId: user.tenantId,
          actorUserId: user.id,
          action: 'auth.password_reset_requested',
          entityType: 'user',
          entityId: user.id,
          meta,
        });
        return issued;
      });
      if (link) await this.mail.tokenLink(email, 'password_reset', link.url, link.expiresAt);
    };
    this.pending = run().catch((err: unknown) => {
      this.logger.error(err);
    });
    return Promise.resolve();
  }

  /** Background work of forgotPassword (tests wait for it). */
  pending: Promise<void> = Promise.resolve();

  options(): AuthOptions {
    return { passwordResetByEmail: this.mail.enabled };
  }

  async resetPassword(
    input: { token: string; password: string },
    meta: RequestMeta,
  ): Promise<void> {
    const passwordHash = await hashSecret(input.password);
    await this.prisma.withSystem(async (tx) => {
      const found = await this.links.findValid(tx, input.token, 'password_reset');
      if (!found || found.user.status !== 'active' || found.user.deletedAt) {
        throw new BadRequestException(INVALID_LINK);
      }
      if (!(await this.links.consume(tx, found.id))) throw new BadRequestException(INVALID_LINK);
      await tx.user.update({
        where: { id: found.userId },
        data: {
          passwordHash,
          passwordChangedAt: new Date(),
          failedLoginCount: 0,
          lockedUntil: null,
        },
      });
      const revoked = await this.sessions.revokeAllForUser(tx, found.userId, 'password_reset');
      await this.audit.record(tx, {
        tenantId: found.user.tenantId,
        actorUserId: found.userId,
        action: 'auth.password_reset',
        entityType: 'user',
        entityId: found.userId,
        after: { sessionsRevoked: revoked },
        meta,
      });
    });
  }

  async changePassword(
    auth: AuthContext,
    input: { currentPassword: string; newPassword: string },
    meta: RequestMeta,
  ): Promise<void> {
    const passwordHash = await hashSecret(input.newPassword);
    await this.prisma.withSystem(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: auth.userId } });
      if (!user.passwordHash || !(await verifySecret(user.passwordHash, input.currentPassword))) {
        throw new BadRequestException('Mevcut şifre hatalı.');
      }
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, passwordChangedAt: new Date() },
      });
      const revoked = await this.sessions.revokeAllForUser(
        tx,
        user.id,
        'password_changed',
        auth.sessionId,
      );
      await this.audit.record(tx, {
        tenantId: user.tenantId,
        actorUserId: user.id,
        action: 'auth.password_changed',
        entityType: 'user',
        entityId: user.id,
        after: { otherSessionsRevoked: revoked },
        meta,
      });
    });
  }

  // ------------------------------------------------------------------- me ---

  async me(auth: AuthContext): Promise<MeResponse> {
    const user = await this.prisma.withSystem((tx) =>
      tx.user.findUniqueOrThrow({
        where: { id: auth.userId },
        include: {
          tenant: true,
          userRoles: { include: { role: true, branch: { select: { name: true } } } },
        },
      }),
    );
    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        locale: user.locale,
        mfaEnabled: user.mfaEnabledAt !== null,
        lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      },
      tenant: user.tenant
        ? {
            id: user.tenant.id,
            name: user.tenant.name,
            slug: user.tenant.slug,
            status: user.tenant.status,
            isDemo: user.tenant.isDemo,
          }
        : null,
      isPlatformAdmin: auth.isPlatformAdmin,
      portal: auth.portal,
      permissions: [...auth.permissions].sort(),
      branchScope: auth.branchScope === 'all' ? 'all' : [...auth.branchScope],
      assignments: user.userRoles.map((ur) => ({
        roleId: ur.roleId,
        roleKey: ur.role.key,
        roleName: ur.role.name,
        branchId: ur.branchId,
        branchName: ur.branch?.name ?? null,
      })),
      plan: auth.tenantId
        ? await this.entitlements.get(auth.tenantId).then((e) => ({
            code: e.planCode,
            name: e.planName,
            status: e.status,
            usable: e.usable,
            trialEndsAt: e.trialEndsAt?.toISOString() ?? null,
            periodEnd: e.currentPeriodEnd?.toISOString() ?? null,
            cancelAtPeriodEnd: e.cancelAtPeriodEnd,
            modules: [...e.modules],
          }))
        : null,
    };
  }
}
