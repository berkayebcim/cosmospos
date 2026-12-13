import type { SystemRoleKey } from '@cosmospos/types';

export interface PermissionDefinition {
  key: string;
  group: string;
  description: string;
  /** Platform permissions are only grantable to platform roles (tenant_id = NULL). */
  scope: 'platform' | 'tenant';
}

const p = (
  key: string,
  group: string,
  description: string,
  scope: 'platform' | 'tenant' = 'tenant',
): PermissionDefinition => ({ key, group, description, scope });

/** Canonical permission catalog. Seeded into the `permissions` table. */
export const PERMISSIONS = [
  p('platform.tenants.manage', 'platform', 'Restoranları (kiracıları) yönetme', 'platform'),
  p('platform.plans.manage', 'platform', 'Paketleri ve limitleri yönetme', 'platform'),
  p('platform.subscriptions.manage', 'platform', 'Abonelikleri yönetme', 'platform'),
  p('platform.support_access', 'platform', 'Kontrollü destek erişimi', 'platform'),
  p('platform.metrics.view', 'platform', 'Platform metriklerini görüntüleme', 'platform'),

  p('tenant.settings.manage', 'tenant', 'İşletme ayarlarını yönetme'),
  p('branch.view', 'branch', 'Şubeleri görüntüleme'),
  p('branch.manage', 'branch', 'Şube oluşturma ve düzenleme'),
  p('employee.view', 'staff', 'Personeli görüntüleme'),
  p('employee.manage', 'staff', 'Personel yönetimi'),
  p('role.manage', 'staff', 'Rol ve yetki yönetimi'),
  p('shift.view', 'staff', 'Vardiyaları görüntüleme'),
  p('shift.manage', 'staff', 'Vardiya planlama'),

  p('menu.view', 'menu', 'Menüyü görüntüleme'),
  p('category.edit', 'menu', 'Kategori düzenleme'),
  p('product.edit', 'menu', 'Ürün düzenleme'),

  p('table.view', 'tables', 'Masaları görüntüleme'),
  p('table.manage', 'tables', 'Masa planı ve masa işlemleri (taşıma, birleştirme)'),
  p('qr.manage', 'tables', 'QR kod ve salon ekranları (oluşturma, yenileme, yazdırma)'),

  p('order.view', 'orders', 'Siparişleri görüntüleme'),
  p('order.create', 'orders', 'Sipariş oluşturma'),
  p('order.update', 'orders', 'Siparişe ürün ekleme / düzenleme'),
  p('order.cancel', 'orders', 'Sipariş iptali'),

  p('kitchen.view', 'kitchen', 'Mutfak ekranını görüntüleme'),
  p('kitchen.process', 'kitchen', 'Sipariş kabul / ret / hazırlama'),

  p('service.view', 'service', 'Servis ekranını görüntüleme'),
  p('service.process', 'service', 'Teslim alma ve masaya servis'),

  p('check.view', 'pos', 'Adisyon görüntüleme'),
  p('check.manage', 'pos', 'Adisyon bölme / birleştirme'),
  p('check.discount', 'pos', 'İndirim uygulama'),
  p('payment.view', 'pos', 'Ödemeleri görüntüleme'),
  p('payment.collect', 'pos', 'Tahsilat alma'),
  p('payment.refund', 'pos', 'İade yapma'),
  p('day_end.close', 'pos', 'Gün sonu alma'),

  p('stock.view', 'inventory', 'Stok görüntüleme'),
  p('stock.manage', 'inventory', 'Stok hareketleri, sayım, fire, transfer'),
  p('recipe.manage', 'inventory', 'Reçete yönetimi'),
  p('supplier.manage', 'inventory', 'Tedarikçi yönetimi'),

  p('report.view', 'reports', 'Operasyonel raporları görüntüleme'),
  p('report.financial', 'reports', 'Finansal raporları görüntüleme (ciro, kârlılık)'),
  p('report.export', 'reports', 'Raporları PDF/Excel dışa aktarma'),
  p('expense.manage', 'reports', 'Gider kaydı ve iptali'),
  p('delivery.manage', 'integrations', 'Online sipariş platformu kanalları ve ürün eşleştirme'),

  p('customer.view', 'customers', 'Müşterileri görüntüleme'),
  p('customer.manage', 'customers', 'Müşteri yönetimi'),
  p('notification.view', 'notifications', 'Bildirimleri görüntüleme'),
  p('subscription.view', 'billing', 'Abonelik bilgisini görüntüleme'),
  p('subscription.manage', 'billing', 'Abonelik değiştirme'),
  p('audit.view', 'security', 'Denetim kayıtlarını görüntüleme'),
] as const satisfies readonly PermissionDefinition[];

export type PermissionKey = (typeof PERMISSIONS)[number]['key'];

const ALL_TENANT = PERMISSIONS.filter((x) => x.scope === 'tenant').map((x) => x.key);
const ALL_PLATFORM = PERMISSIONS.filter((x) => x.scope === 'platform').map((x) => x.key);

export interface SystemRoleDefinition {
  key: SystemRoleKey;
  name: string;
  scope: 'platform' | 'tenant';
  permissions: readonly PermissionKey[];
}

/** Default system roles. Tenants may create custom roles from the same catalog. */
export const SYSTEM_ROLES: readonly SystemRoleDefinition[] = [
  { key: 'platform_admin', name: 'Platform Admin', scope: 'platform', permissions: ALL_PLATFORM },
  { key: 'owner', name: 'Restoran Sahibi', scope: 'tenant', permissions: ALL_TENANT },
  {
    key: 'manager',
    name: 'Müdür',
    scope: 'tenant',
    permissions: ALL_TENANT.filter((k) => k !== 'role.manage' && k !== 'subscription.manage'),
  },
  {
    key: 'branch_manager',
    name: 'Şube Müdürü',
    scope: 'tenant',
    permissions: [
      'branch.view',
      'employee.view',
      'employee.manage',
      'shift.view',
      'shift.manage',
      'menu.view',
      'product.edit',
      'table.view',
      'table.manage',
      'qr.manage',
      'order.view',
      'order.create',
      'order.update',
      'order.cancel',
      'kitchen.view',
      'kitchen.process',
      'service.view',
      'service.process',
      'check.view',
      'check.manage',
      'check.discount',
      'payment.view',
      'payment.collect',
      'payment.refund',
      'day_end.close',
      'stock.view',
      'stock.manage',
      'report.view',
      'customer.view',
      'notification.view',
    ],
  },
  {
    key: 'cashier',
    name: 'Kasa',
    scope: 'tenant',
    permissions: [
      'menu.view',
      'table.view',
      'order.view',
      'order.create',
      'order.update',
      'service.view',
      'check.view',
      'check.manage',
      'payment.view',
      'payment.collect',
      'customer.view',
      'notification.view',
    ],
  },
  {
    key: 'kitchen_lead',
    name: 'Mutfak Sorumlusu',
    scope: 'tenant',
    permissions: [
      'menu.view',
      'order.view',
      'kitchen.view',
      'kitchen.process',
      'stock.view',
      'notification.view',
    ],
  },
  {
    key: 'kitchen_staff',
    name: 'Mutfak Personeli',
    scope: 'tenant',
    permissions: ['kitchen.view', 'kitchen.process', 'stock.view', 'notification.view'],
  },
  {
    key: 'waiter',
    name: 'Garson',
    scope: 'tenant',
    permissions: [
      'menu.view',
      'table.view',
      'order.view',
      'order.create',
      'order.update',
      'service.view',
      'service.process',
      'check.view',
      'notification.view',
    ],
  },
  {
    key: 'stock_manager',
    name: 'Stok Sorumlusu',
    scope: 'tenant',
    permissions: [
      'menu.view',
      'stock.view',
      'stock.manage',
      'recipe.manage',
      'supplier.manage',
      'notification.view',
    ],
  },
];

// ------------------------------------------------------------ staff portals ---

/** Where a session was opened: the management panel or a staff-only screen. */
export type StaffPortal = 'management' | 'waiter' | 'kitchen';
export const STAFF_PORTALS: readonly StaffPortal[] = ['management', 'waiter', 'kitchen'];

/**
 * Permissions a waiter or kitchen session may use. A session opened from a
 * staff login is limited to these even when the account holds more, so a
 * shared tablet in the kitchen can never reach the cash desk or reports.
 */
export const PORTAL_PERMISSIONS: Readonly<Record<'waiter' | 'kitchen', readonly string[]>> = {
  waiter: [
    'menu.view',
    'table.view',
    'order.view',
    'order.create',
    'order.update',
    'service.view',
    'service.process',
    'check.view',
    'notification.view',
  ],
  kitchen: [
    'menu.view',
    'order.view',
    'kitchen.view',
    'kitchen.process',
    'stock.view',
    'notification.view',
  ],
};

/** The permission an account needs to sign in to a staff portal. */
export const PORTAL_ENTRY_PERMISSION: Readonly<Record<'waiter' | 'kitchen', string>> = {
  waiter: 'service.view',
  kitchen: 'kitchen.view',
};

/** Accounts whose permissions all belong to staff portals use those logins, not the panel. */
export function isStaffOnly(permissions: Iterable<string>): boolean {
  const staff = new Set([...PORTAL_PERMISSIONS.waiter, ...PORTAL_PERMISSIONS.kitchen]);
  let any = false;
  for (const p of permissions) {
    any = true;
    if (!staff.has(p)) return false;
  }
  return any;
}
