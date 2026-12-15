import type { RoleAssignmentView, TokenLinkResponse } from './auth';

/** Shapes returned by the administration API (Phase 3). Dates are ISO strings. */

export interface TenantUserView {
  id: string;
  /** Null for a staff profile a manager created with a username. */
  email: string | null;
  /** Sign-in name of a staff profile; null for invited (e-mail) accounts. */
  username: string | null;
  /** The staff card linked to this account, if any. */
  employee: { id: string; branchName: string; isActive: boolean } | null;
  fullName: string;
  status: 'active' | 'invited' | 'disabled';
  lastLoginAt: string | null;
  mfaEnabled: boolean;
  createdAt: string;
  assignments: RoleAssignmentView[];
}

export interface InviteUserResponse {
  user: TenantUserView;
  invitation: TokenLinkResponse;
}

export interface RoleView {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  assignedUsers: number;
}

export interface PermissionView {
  key: string;
  group: string;
  description: string;
}

export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type OpeningHours = Partial<Record<WeekdayKey, { open: string; close: string }[]>>;

export interface BranchView {
  id: string;
  name: string;
  slug: string;
  addressLine: string | null;
  city: string | null;
  district: string | null;
  postalCode: string | null;
  phone: string | null;
  email: string | null;
  taxOffice: string | null;
  taxNumber: string | null;
  timezone: string;
  currency: string;
  defaultTaxRateBps: number;
  openingHours: OpeningHours;
  stockDeduction: 'on_accept' | 'on_ready' | 'on_payment' | 'manual';
  requireKitchenAcceptance: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** One person on the staff screen: card, sign-in account, or both. */
export interface StaffDirectoryEntry {
  /** The card id, or the account id for an account without a card. */
  id: string;
  employee: EmployeeView | null;
  account: TenantUserView | null;
}

/** Counts for the staff card screen (active cards unless stated). */
export interface EmployeeSummary {
  active: number;
  inactive: number;
  withAccount: number;
  withoutAccount: number;
  withPin: number;
}

export interface EmployeeView {
  id: string;
  branchId: string;
  userId: string | null;
  firstName: string;
  lastName: string;
  phone: string | null;
  position: string | null;
  hiredAt: string | null;
  terminatedAt: string | null;
  isActive: boolean;
  hasPin: boolean;
  pinLockedUntil: string | null;
  createdAt: string;
  branch: { id: string; name: string };
  user: {
    id: string;
    email: string | null;
    username: string | null;
    fullName: string;
    status: string;
  } | null;
}

export interface ShiftView {
  id: string;
  branchId: string;
  employeeId: string;
  startsAt: string;
  endsAt: string;
  clockInAt: string | null;
  clockOutAt: string | null;
  status: 'scheduled' | 'active' | 'completed' | 'missed' | 'cancelled';
  note: string | null;
  employee: { id: string; firstName: string; lastName: string; position: string | null };
}

export interface CustomerView {
  id: string;
  fullName: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  kvkkNoticeAcceptedAt: string | null;
  marketingConsentAt: string | null;
  createdAt: string;
  updatedAt: string;
  orderCount: number;
}

export interface CustomerDetailView extends CustomerView {
  stats: {
    visits: number;
    spentMinor: number;
    averageMinor: number;
    firstVisitAt: string | null;
    lastVisitAt: string | null;
    topProducts: { name: string; quantity: number }[];
  };
}

export interface SubscriptionSummary {
  status: string;
  plan: { code: string; name: string };
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
}

export interface TenantProfile {
  id: string;
  name: string;
  slug: string;
  legalName: string | null;
  status: string;
  isDemo: boolean;
  createdAt: string;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  subscription: SubscriptionSummary | null;
  usage: {
    branches: { used: number; limit: number | null };
    users: { used: number; limit: number | null };
    activeEmployees: number;
  };
}

export interface AuditLogView {
  id: string;
  tenantId: string | null;
  branchId: string | null;
  actorType: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ipAddress: string | null;
  createdAt: string;
  tenant?: { name: string } | null;
}

export interface NotificationView {
  id: string;
  type: string;
  title: string;
  body: string | null;
  data: { href?: string; [key: string]: unknown };
  readAt: string | null;
  createdAt: string;
}

export type SupportAccessState =
  'requested' | 'active' | 'expired' | 'rejected' | 'revoked' | 'cancelled';

export interface SupportAccessView {
  id: string;
  reason: string;
  durationHours: number;
  state: SupportAccessState;
  decisionNote: string | null;
  decidedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  lastAccessedAt: string | null;
  createdAt: string;
  tenantId?: string;
  tenantName?: string;
}

export interface PlatformTenantSummary {
  id: string;
  name: string;
  slug: string;
  status: string;
  isDemo: boolean;
  createdAt: string;
  suspendedAt: string | null;
  subscription: SubscriptionSummary | null;
  branchCount: number;
  userCount: number;
}

export interface PlatformTenantDetail extends PlatformTenantSummary {
  legalName: string | null;
  suspendReason: string | null;
  owners: {
    id: string;
    email: string;
    fullName: string;
    status: string;
    lastLoginAt: string | null;
  }[];
  activeEmployeeCount: number;
  platformActivity: {
    id: string;
    action: string;
    actorUserId: string | null;
    after: unknown;
    createdAt: string;
  }[];
  supportAccess: { id: string; expiresAt: string } | null;
}

export interface PlatformMetrics {
  tenants: { total: number; trial: number; active: number; suspended: number; inactive: number };
  branches: number;
  users: number;
  trialsEndingIn7Days: number;
  newTenantsByMonth: { month: string; count: number }[];
}

export interface PlatformPlan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  /** The package's default trial length; the form may choose another (0 = no trial). */
  trialDays: number;
  priceMonthlyMinor: number;
  priceYearlyMinor: number;
  currency: string;
}

export interface CreateTenantResponse {
  tenant: { id: string; name: string; slug: string; status: string };
  branch: { id: string; name: string; slug: string };
  owner: { id: string; email: string };
  invitation: TokenLinkResponse;
}

export interface SupportOverview {
  branches: {
    id: string;
    name: string;
    slug: string;
    city: string | null;
    timezone: string;
    currency: string;
    isActive: boolean;
    requireKitchenAcceptance: boolean;
    stockDeduction: string;
  }[];
  users: {
    id: string;
    email: string;
    fullName: string;
    status: string;
    lastLoginAt: string | null;
    mfaEnabled: boolean;
    roles: { key: string; name: string; branchId: string | null }[];
  }[];
  activeEmployeeCount: number;
  recentAudit: {
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    actorUserId: string | null;
    createdAt: string;
  }[];
}
