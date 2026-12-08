/**
 * Domain enums shared by API and web. Values mirror the PostgreSQL enums
 * defined in apps/api/prisma/schema.prisma — keep both in sync.
 * Lowercase snake_case values are part of the public API contract.
 */

export const ORDER_STATUSES = [
  'draft',
  'placed',
  'pending_acceptance',
  'accepted',
  'rejected',
  'preparing',
  'partially_ready',
  'ready',
  'picked_up',
  'served',
  'cancelled',
  'completed',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'unpaid',
  'pending',
  'partially_paid',
  'paid',
  'failed',
  'partially_refunded',
  'refunded',
] as const;
export type OrderPaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const KITCHEN_TICKET_STATUSES = [
  'new',
  'pending_acceptance',
  'accepted',
  'preparing',
  'partially_ready',
  'ready',
  'rejected',
  'cancelled',
] as const;
export type KitchenTicketStatus = (typeof KITCHEN_TICKET_STATUSES)[number];

export const TABLE_STATUSES = [
  'available',
  'awaiting_order',
  'preparing',
  'awaiting_service',
  'open_check',
  'check_closed',
] as const;
export type TableStatus = (typeof TABLE_STATUSES)[number];

export const STATION_TYPES = ['hot', 'cold', 'beverage', 'dessert', 'other'] as const;
export type StationType = (typeof STATION_TYPES)[number];

export const PAYMENT_METHODS = ['cash', 'card_manual', 'online', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const TENANT_STATUSES = ['trial', 'active', 'suspended', 'inactive'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const SYSTEM_ROLE_KEYS = [
  'platform_admin',
  'owner',
  'manager',
  'branch_manager',
  'cashier',
  'kitchen_lead',
  'kitchen_staff',
  'waiter',
  'stock_manager',
] as const;
export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];
