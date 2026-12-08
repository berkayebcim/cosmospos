/**
 * ORBITORA design tokens. CSS custom properties in tokens.css are the
 * runtime source; this object mirrors them for non-CSS consumers
 * (charts, PDF exports, emails).
 */
export const colors = {
  deepNavy: '#172B3A',
  emerald: '#0F9D83',
  background: '#F5F7F8',
  surface: '#FFFFFF',
  border: '#DCE3E7',
  textPrimary: '#172B3A',
  textSecondary: '#64748B',
  success: '#16A37A',
  warning: '#F4A340',
  danger: '#D9534F',
  info: '#3985C6',
} as const;

/** 8px spacing scale. */
export const spacing = { 0: 0, 1: 8, 2: 16, 3: 24, 4: 32, 5: 40, 6: 48, 8: 64, 10: 80 } as const;

export const radius = { sm: 8, md: 12, lg: 16 } as const;

export const motion = {
  durationFast: 0.15,
  durationBase: 0.22,
  durationSlow: 0.35,
  easeOut: [0.16, 1, 0.3, 1] as const,
} as const;

export const fontFamily = {
  sans: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
} as const;
