/** Shapes shared by the API and the web client for authentication. */

export interface AuthenticatedResponse {
  status: 'authenticated';
  accessToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
}

export interface MfaRequiredResponse {
  status: 'mfa_required';
  challengeToken: string;
}

export interface MfaEnrollmentRequiredResponse {
  status: 'mfa_enrollment_required';
  challengeToken: string;
}

export type LoginResponse =
  AuthenticatedResponse | MfaRequiredResponse | MfaEnrollmentRequiredResponse;

export interface MfaEnrollmentStart {
  /** Base32 secret for manual entry. */
  secret: string;
  otpauthUri: string;
}

export interface MfaEnrollmentComplete extends AuthenticatedResponse {
  /** Shown once. Each code can replace one authenticator code. */
  recoveryCodes: string[];
}

export interface RoleAssignmentView {
  roleId: string;
  roleKey: string;
  roleName: string;
  branchId: string | null;
  branchName: string | null;
}

export interface MeResponse {
  user: {
    id: string;
    email: string | null;
    username: string | null;
    fullName: string;
    locale: string;
    mfaEnabled: boolean;
    lastLoginAt: string | null;
  };
  tenant: { id: string; name: string; slug: string; status: string; isDemo: boolean } | null;
  isPlatformAdmin: boolean;
  /** Login the session came from; waiter and kitchen sessions see only their screen. */
  portal: 'management' | 'waiter' | 'kitchen';
  /** Union of permission keys across all assignments. */
  permissions: string[];
  /** 'all' when at least one role applies tenant-wide. */
  branchScope: 'all' | string[];
  assignments: RoleAssignmentView[];
  /** The business's plan: included modules and subscription state (null for platform admins). */
  plan: {
    code: string | null;
    name: string | null;
    status: string | null;
    usable: boolean;
    trialEndsAt: string | null;
    periodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    modules: string[];
  } | null;
}

export interface SessionView {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  current: boolean;
}

export interface TokenLinkResponse {
  /** Full link to share with the user. Shown once; only its hash is stored. */
  url: string;
  expiresAt: string;
  /** The link was also e-mailed to the person (an SMTP server is configured). */
  emailed: boolean;
}

/** What the sign-in screen may offer. */
export interface AuthOptions {
  passwordResetByEmail: boolean;
}

export interface InvitationInfo {
  email: string;
  fullName: string;
  tenantName: string | null;
  expiresAt: string;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}
