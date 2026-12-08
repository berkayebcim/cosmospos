import type { Metadata } from 'next';
import { PlatformShell } from './platform-shell';

export const metadata: Metadata = {
  title: { default: 'Platform paneli', template: '%s · ORBITORA Platform' },
  robots: { index: false },
};

export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  return <PlatformShell>{children}</PlatformShell>;
}
