/**
 * CosmosPos design tokens. CSS custom properties in tokens.css are the
 * runtime source; this object mirrors them for non-CSS consumers
 * (charts, PDF exports, emails).
 */
export const colors = {
  ink: '#07070A',
  brand: '#FF7800',
  brandBlue: '#0700FF',
  brandViolet: '#8F5BFF',
  background: '#FAFAFA',
  surface: '#FFFFFF',
  border: '#E4E4E7',
  textPrimary: '#0A0A0A',
  textSecondary: '#62626C',
  success: '#009966',
  warning: '#F0A800',
  danger: '#D93036',
  info: '#4A43FF',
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
