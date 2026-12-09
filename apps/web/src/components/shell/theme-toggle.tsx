'use client';

import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { THEME_STORAGE_KEY } from '../../lib/theme';
import { IconButton } from '../ui/overlay';

type Theme = 'light' | 'dark';

/** Switches between the white and the dark theme; until used, the device setting applies. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>('dark');
  useEffect(() => {
    const pinned = document.documentElement.dataset.theme;
    const system = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    setTheme(pinned === 'light' || pinned === 'dark' ? pinned : system);
  }, []);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const toggle = () => {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage blocked: the choice lasts until the page is closed.
    }
  };
  const Icon = theme === 'dark' ? Sun : Moon;
  return (
    <IconButton label={next === 'light' ? 'Beyaz temaya geç' : 'Koyu temaya geç'} onClick={toggle}>
      <Icon className="size-[18px]" aria-hidden />
    </IconButton>
  );
}
