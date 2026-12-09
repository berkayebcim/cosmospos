import { describe, expect, it } from 'vitest';
import { isActive, PLATFORM_NAV, RESTAURANT_NAV, visibleNav } from './nav';

describe('navigation', () => {
  it('lists all 23 restaurant destinations in sidebar order', () => {
    expect(RESTAURANT_NAV).toHaveLength(23);
    expect(new Set(RESTAURANT_NAV.map((i) => i.href)).size).toBe(23);
  });

  it('hides screens that are not built yet, even with permission (OI-38)', () => {
    const staff = RESTAURANT_NAV.find((i) => i.href === '/app/staff')!;
    const draft = { ...staff, href: '/app/draft', ready: false };
    const hrefs = visibleNav([staff, draft], new Set(['employee.view'])).map((i) => i.href);
    expect(hrefs).toEqual(['/app/staff']);
  });

  it('hides screens whose module is not in the business plan', () => {
    const perms = new Set(['check.view', 'stock.view', 'report.financial', 'order.view']);
    const starter = new Set([
      'module.qr_menu',
      'module.orders',
      'module.kitchen',
      'module.reports',
    ]);
    const hrefs = visibleNav(RESTAURANT_NAV, perms, starter).map((i) => i.href);
    expect(hrefs).toContain('/app/reports');
    expect(hrefs).not.toContain('/app/pos');
    expect(hrefs).not.toContain('/app/stock');
    // Platform panel: no plan filter.
    expect(visibleNav(RESTAURANT_NAV, perms, null).map((i) => i.href)).toContain('/app/pos');
  });

  it('hides screens the user has no permission for', () => {
    const hrefs = visibleNav(RESTAURANT_NAV, new Set()).map((i) => i.href);
    expect(hrefs).toEqual(['/app']);
    expect(visibleNav(PLATFORM_NAV, new Set())).toHaveLength(0);
  });

  it('marks the active item without matching the root on sub pages', () => {
    expect(isActive('/app/staff/accounts', '/app/staff')).toBe(true);
    expect(isActive('/app/staff', '/app')).toBe(false);
    expect(isActive('/app', '/app')).toBe(true);
  });
});
