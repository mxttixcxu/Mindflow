export type AccentColor = 'violet' | 'emerald' | 'blue' | 'amber' | 'rose';

export interface AccentPalette {
  id: AccentColor;
  primary: string;
  light: string;
  dark: string;
  glow: string;
  heatmap: [string, string, string, string, string];
}

export const ACCENT_PALETTES: Record<AccentColor, AccentPalette> = {
  violet: {
    id: 'violet',
    primary: '#8b5cf6',
    light: '#a78bfa',
    dark: '#7c3aed',
    glow: 'rgba(139, 92, 246, 0.5)',
    heatmap: ['rgba(139,92,246,0.08)', 'rgba(139,92,246,0.28)', 'rgba(139,92,246,0.52)', 'rgba(139,92,246,0.76)', '#8b5cf6'],
  },
  emerald: {
    id: 'emerald',
    primary: '#10b981',
    light: '#34d399',
    dark: '#059669',
    glow: 'rgba(16, 185, 129, 0.5)',
    heatmap: ['rgba(16,185,129,0.08)', 'rgba(16,185,129,0.28)', 'rgba(16,185,129,0.52)', 'rgba(16,185,129,0.76)', '#10b981'],
  },
  blue: {
    id: 'blue',
    primary: '#3b82f6',
    light: '#60a5fa',
    dark: '#2563eb',
    glow: 'rgba(59, 130, 246, 0.5)',
    heatmap: ['rgba(59,130,246,0.08)', 'rgba(59,130,246,0.28)', 'rgba(59,130,246,0.52)', 'rgba(59,130,246,0.76)', '#3b82f6'],
  },
  amber: {
    id: 'amber',
    primary: '#f59e0b',
    light: '#fbbf24',
    dark: '#d97706',
    glow: 'rgba(245, 158, 11, 0.5)',
    heatmap: ['rgba(245,158,11,0.08)', 'rgba(245,158,11,0.28)', 'rgba(245,158,11,0.52)', 'rgba(245,158,11,0.76)', '#f59e0b'],
  },
  rose: {
    id: 'rose',
    primary: '#f43f5e',
    light: '#fb7185',
    dark: '#e11d48',
    glow: 'rgba(244, 63, 94, 0.5)',
    heatmap: ['rgba(244,63,94,0.08)', 'rgba(244,63,94,0.28)', 'rgba(244,63,94,0.52)', 'rgba(244,63,94,0.76)', '#f43f5e'],
  },
};

export const ACCENT_LIST: AccentColor[] = ['violet', 'emerald', 'blue', 'amber', 'rose'];

export function getAccentPalette(accent?: AccentColor): AccentPalette {
  return ACCENT_PALETTES[accent || 'violet'] || ACCENT_PALETTES.violet;
}
