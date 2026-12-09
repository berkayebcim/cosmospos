import type { Metadata } from 'next';
import { RestaurantShell } from './restaurant-shell';

export const metadata: Metadata = {
  title: { default: 'Restoran paneli', template: '%s · CosmosPos' },
  robots: { index: false },
};

export default function RestaurantLayout({ children }: { children: React.ReactNode }) {
  return <RestaurantShell>{children}</RestaurantShell>;
}
