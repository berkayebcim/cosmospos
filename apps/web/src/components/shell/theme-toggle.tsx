'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { THEME_STORAGE_KEY } from '../../lib/theme';
import { IconButton } from '../ui/overlay';

type Theme = 'system' | 'light' | 'dark';
const KEY = THEME_STORAGE_KEY;
const NEXT: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' };
const LABEL: Record<Theme, string> = {
  system: 'Tema: sistem (açık temaya geç)',
  light: 'Tema: açık (koyu temaya geç)',
  dark: 'Tema: koyu (sistem temasına geç)',
};

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>('system');
  useEffect(() => {
    const t = localStorage.getItem(KEY);
    if (t === 'light' || t === 'dark') setTheme(t);
  }, []);
  const cycle = () => {
    const next = NEXT[theme];
    setTheme(next);
    if (next === 'system') {
      localStorage.removeItem(KEY);
      delete document.documentElement.dataset.theme;
    } else {
      localStorage.setItem(KEY, next);
      document.documentElement.dataset.theme = next;
    }
  };
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  return (
    <IconButton label={LABEL[theme]} onClick={cycle}>
      <Icon className="size-[18px]" aria-hidden />
    </IconButton>
  );
}
