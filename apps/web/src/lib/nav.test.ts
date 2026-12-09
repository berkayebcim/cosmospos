import { describe, expect, it } from 'vitest';
import { isActive, PLATFORM_NAV, RESTAURANT_NAV, visibleNav } from './nav';

describe('navigation', () => {
  it('lists all 22 restaurant destinations in sidebar order', () => {
    expect(RESTAURANT_NAV).toHaveLength(22);
    expect(new Set(RESTAURANT_NAV.map((i) => i.href)).size).toBe(22);
  });

  it('hides screens that are not built yet, even with permission (OI-38)', () => {
    const all = new Set(['stock.view', 'subscription.view', 'employee.view', 'branch.view']);
    const hrefs = visibleNav(RESTAURANT_NAV, all).map((i) => i.href);
    expect(hrefs).toContain('/app/staff');
    expect(hrefs).toContain('/app/stock');
    expect(hrefs).not.toContain('/app/subscription');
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
