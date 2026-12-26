import type { ThemePresetId, ThemeSettings } from '../types/media';

export interface ThemePreset {
  id: ThemePresetId;
  name: string;
  accentColor: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  { id: 'spotify-green', name: 'Emerald Pulse', accentColor: '#1DB954' },
  { id: 'crimson-red', name: 'Crimson Red', accentColor: '#E53945' },
  { id: 'ocean-blue', name: 'Ocean Blue', accentColor: '#2596FF' },
  { id: 'purple-neon', name: 'Purple Neon', accentColor: '#9D4EDD' },
  { id: 'orange', name: 'Sunset Orange', accentColor: '#FF6D2E' },
];

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  mode: 'amoled',
  preset: 'spotify-green',
  accentColor: '#1DB954',
  dynamicArtworkColor: false,
  backgroundStyle: 'ambient-glow',
};

export function isValidHexColor(hex: string): boolean {
  return /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.test(hex.trim());
}

export function normalizeHex(hex: string): string {
  const trimmed = hex.trim();
  if (!isValidHexColor(trimmed)) return '#1DB954';
  if (trimmed.length === 4) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
  }
  return trimmed.toUpperCase();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const normalized = normalizeHex(hex).slice(1);
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const channels = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function getAccessibleForeground(bgHex: string): string {
  const lum = getRelativeLuminance(bgHex);
  return lum > 0.36 ? '#0A0A0B' : '#FFFFFF';
}

export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${clamped})`;
}

export function applyThemeToDocument(theme: ThemeSettings, dynamicAccent?: string | null): void {
  const root = document.documentElement;
  if (theme.mode === 'light') {
    root.classList.remove('dark');
    root.dataset.mode = 'light';
  } else {
    root.classList.add('dark');
    root.dataset.mode = theme.mode;
  }

  const effectiveAccent =
    theme.dynamicArtworkColor && dynamicAccent && isValidHexColor(dynamicAccent)
      ? normalizeHex(dynamicAccent)
      : normalizeHex(theme.accentColor);

  root.style.setProperty('--vybe-accent', effectiveAccent);
  root.style.setProperty('--vybe-accent-fg', getAccessibleForeground(effectiveAccent));
  root.style.setProperty('--vybe-accent-soft', hexToRgba(effectiveAccent, theme.mode === 'light' ? 0.14 : 0.18));
}
