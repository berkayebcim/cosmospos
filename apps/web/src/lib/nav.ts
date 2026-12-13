import type { LucideIcon } from 'lucide-react';
import {
  BadgePercent,
  Banknote,
  BarChart3,
  Bike,
  Boxes,
  Building2,
  CalendarClock,
  ChefHat,
  ClipboardList,
  CreditCard,
  FileClock,
  Gauge,
  HandPlatter,
  Inbox,
  LayoutDashboard,
  LayoutGrid,
  LifeBuoy,
  Package,
  PlugZap,
  ListTree,
  QrCode,
  ReceiptText,
  ScrollText,
  Settings,
  Shapes,
  Store,
  UserRound,
  Users,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Any of these permissions shows the item. Empty = every signed-in user. */
  anyOf: string[];
  /** Development phase in which the screen works with real data. */
  phase: number;
  /** OI-38: an item is shown only once its screen is complete with a real backend. */
  ready: boolean;
  group: 'operations' | 'catalog' | 'finance' | 'people' | 'business';
  /** Plan module the screen belongs to; hidden when the business's plan lacks it. */
  module?: string;
}

/**
 * Restaurant panel navigation: all 25 destinations of the product, in sidebar
 * order. Items whose phase has not shipped stay hidden (never a dead link).
 */
export const RESTAURANT_NAV: NavItem[] = [
  {
    href: '/app',
    label: 'Genel Bakış',
    icon: LayoutDashboard,
    anyOf: [],
    phase: 3,
    ready: true,
    group: 'operations',
  },
  {
    href: '/app/orders',
    label: 'Siparişler',
    icon: ClipboardList,
    anyOf: ['order.view'],
    phase: 6,
    ready: true,
    group: 'operations',
  },
  {
    href: '/app/delivery',
    label: 'Online Siparişler',
    icon: Bike,
    anyOf: ['order.view'],
    phase: 12,
    ready: true,
    group: 'operations',
    module: 'module.integrations',
  },
  {
    href: '/app/tables',
    label: 'Masalar',
    icon: LayoutGrid,
    anyOf: ['table.view'],
    phase: 5,
    ready: true,
    group: 'operations',
  },
  {
    href: '/app/qr',
    label: 'QR Yönetimi',
    icon: QrCode,
    anyOf: ['qr.manage'],
    phase: 5,
    ready: true,
    group: 'operations',
  },
  {
    href: '/app/kitchen',
    label: 'Mutfak',
    icon: ChefHat,
    anyOf: ['kitchen.view'],
    phase: 7,
    ready: true,
    group: 'operations',
    module: 'module.kitchen',
  },
  {
    href: '/app/waiters',
    label: 'Garson',
    icon: HandPlatter,
    anyOf: ['service.view'],
    phase: 8,
    ready: true,
    group: 'operations',
    module: 'module.waiter',
  },
  {
    href: '/app/menu',
    label: 'Menü Yönetimi',
    icon: ListTree,
    anyOf: ['menu.view'],
    phase: 4,
    ready: true,
    group: 'catalog',
  },
  {
    href: '/app/products',
    label: 'Ürünler',
    icon: UtensilsCrossed,
    anyOf: ['product.edit', 'menu.view'],
    phase: 4,
    ready: true,
    group: 'catalog',
  },
  {
    href: '/app/categories',
    label: 'Kategoriler',
    icon: Shapes,
    anyOf: ['category.edit'],
    phase: 4,
    ready: true,
    group: 'catalog',
  },
  {
    href: '/app/campaigns',
    label: 'Kampanyalar',
    icon: BadgePercent,
    anyOf: ['product.edit'],
    phase: 13,
    ready: true,
    group: 'catalog',
  },
  {
    href: '/app/stock',
    label: 'Stok',
    icon: Boxes,
    anyOf: ['stock.view'],
    phase: 10,
    ready: true,
    group: 'catalog',
    module: 'module.stock',
  },
  {
    href: '/app/recipes',
    label: 'Reçeteler',
    icon: ScrollText,
    anyOf: ['recipe.manage', 'stock.view'],
    phase: 10,
    ready: true,
    group: 'catalog',
    module: 'module.stock',
  },
  {
    href: '/app/pos',
    label: 'Kasa',
    icon: Wallet,
    anyOf: ['check.view'],
    phase: 9,
    ready: true,
    group: 'finance',
    module: 'module.pos',
  },
  {
    href: '/app/payments',
    label: 'Ödemeler',
    icon: CreditCard,
    anyOf: ['payment.view'],
    phase: 9,
    ready: true,
    group: 'finance',
    module: 'module.pos',
  },
  {
    href: '/app/day-end',
    label: 'Gün Sonu',
    icon: Banknote,
    anyOf: ['payment.view', 'day_end.close'],
    phase: 9,
    ready: true,
    group: 'finance',
    module: 'module.pos',
  },
  {
    href: '/app/expenses',
    label: 'Giderler',
    icon: ReceiptText,
    anyOf: ['report.financial'],
    phase: 11,
    ready: true,
    group: 'finance',
    module: 'module.reports',
  },
  {
    href: '/app/reports',
    label: 'Raporlar',
    icon: BarChart3,
    anyOf: ['report.financial'],
    phase: 11,
    ready: true,
    group: 'finance',
    module: 'module.reports',
  },
  {
    href: '/app/staff',
    label: 'Personel',
    icon: Users,
    anyOf: ['employee.view'],
    phase: 3,
    ready: true,
    group: 'people',
  },
  {
    href: '/app/shifts',
    label: 'Vardiyalar',
    icon: CalendarClock,
    anyOf: ['shift.view'],
    phase: 3,
    ready: true,
    group: 'people',
  },
  {
    href: '/app/customers',
    label: 'Müşteriler',
    icon: UserRound,
    anyOf: ['customer.view'],
    phase: 3,
    ready: true,
    group: 'people',
  },
  {
    href: '/app/branches',
    label: 'Şubeler',
    icon: Store,
    anyOf: ['branch.view'],
    phase: 3,
    ready: true,
    group: 'business',
  },
  {
    href: '/app/integrations',
    label: 'Entegrasyonlar',
    icon: PlugZap,
    anyOf: ['delivery.manage', 'tenant.settings.manage'],
    phase: 14,
    ready: true,
    group: 'business',
  },
  {
    href: '/app/subscription',
    label: 'Abonelik',
    icon: ReceiptText,
    anyOf: ['subscription.view'],
    phase: 12,
    ready: true,
    group: 'business',
  },
  {
    href: '/app/settings',
    label: 'Ayarlar',
    icon: Settings,
    anyOf: ['tenant.settings.manage', 'role.manage', 'audit.view'],
    phase: 3,
    ready: true,
    group: 'business',
  },
];

export const NAV_GROUP_LABELS: Record<NavItem['group'], string> = {
  operations: 'Operasyon',
  catalog: 'Menü ve stok',
  finance: 'Kasa ve raporlar',
  people: 'Ekip ve müşteriler',
  business: 'İşletme',
};

export const PLATFORM_NAV: NavItem[] = [
  {
    href: '/admin',
    label: 'Genel Bakış',
    icon: Gauge,
    anyOf: ['platform.metrics.view'],
    phase: 3,
    ready: true,
    group: 'operations',
  },
  {
    href: '/admin/tenants',
    label: 'Restoranlar',
    icon: Building2,
    anyOf: ['platform.tenants.manage'],
    phase: 3,
    ready: true,
    group: 'operations',
  },
  {
    href: '/admin/demo-requests',
    label: 'Demo Talepleri',
    icon: Inbox,
    anyOf: ['platform.tenants.manage'],
    phase: 13,
    ready: true,
    group: 'operations',
  },
  {
    href: '/admin/subscriptions',
    label: 'Abonelikler',
    icon: CreditCard,
    anyOf: ['platform.subscriptions.manage'],
    phase: 12,
    ready: true,
    group: 'operations',
  },
  {
    href: '/admin/plans',
    label: 'Paketler',
    icon: Package,
    anyOf: ['platform.plans.manage'],
    phase: 12,
    ready: true,
    group: 'operations',
  },
  {
    href: '/admin/support-access',
    label: 'Destek erişimi',
    icon: LifeBuoy,
    anyOf: ['platform.support_access'],
    phase: 3,
    ready: true,
    group: 'operations',
  },
  {
    href: '/admin/audit-logs',
    label: 'Denetim kayıtları',
    icon: FileClock,
    anyOf: ['platform.tenants.manage'],
    phase: 3,
    ready: true,
    group: 'operations',
  },
];

/**
 * Items the principal may see: ready, permitted and (for a business) part of its plan.
 * `modules` null = no plan filter (platform panel).
 */
export function visibleNav(
  items: NavItem[],
  permissions: ReadonlySet<string>,
  modules: ReadonlySet<string> | null = null,
): NavItem[] {
  return items.filter(
    (i) =>
      i.ready &&
      (i.anyOf.length === 0 || i.anyOf.some((p) => permissions.has(p))) &&
      (!i.module || !modules || modules.has(i.module)),
  );
}

export function isActive(pathname: string, href: string): boolean {
  if (href === '/app' || href === '/admin') return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}
