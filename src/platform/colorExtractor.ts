/**
 * Lightweight canvas-based color & multi-stop gradient extractor for dynamic album artwork theming.
 * Samples a tiny thumbnail and caches results to keep RAM and CPU minimal on low-end Android devices.
 */
import {
  type ArtworkPalette,
  buildArtworkPaletteFromPixels,
  DEFAULT_BURGUNDY_PALETTE,
} from '../utils/artworkPalette';

const MAX_CACHE_ENTRIES = 40;
const colorCache = new Map<string, string>();
const paletteCache = new Map<string, ArtworkPalette>();

function setCachedColor(key: string, hex: string): void {
  if (colorCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = colorCache.keys().next().value;
    if (firstKey !== undefined) colorCache.delete(firstKey);
  }
  colorCache.set(key, hex);
}

function setCachedPalette(key: string, palette: ArtworkPalette): void {
  if (paletteCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = paletteCache.keys().next().value;
    if (firstKey !== undefined) paletteCache.delete(firstKey);
  }
  paletteCache.set(key, palette);
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function extractDominantColor(imageUrl: string): Promise<string | null> {
  if (!imageUrl) return Promise.resolve(null);
  const cached = colorCache.get(imageUrl);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const size = 20;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        canvas.width = 0;
        canvas.height = 0;
        let bestR = 0;
        let bestG = 0;
        let bestB = 0;
        let bestScore = -1;

        // Favor rich, saturated, mid-bright tones for crisp accent contrast
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          if (lum < 0.18 || lum > 0.9) continue;
          const score = sat * 1.8 + (1 - Math.abs(lum - 0.55));
          if (score > bestScore) {
            bestScore = score;
            bestR = r;
            bestG = g;
            bestB = b;
          }
        }

        if (bestScore < 0) {
          resolve(null);
          return;
        }

        // Slightly lift brightness so it pops cleanly against AMOLED black
        const boost = 1.18;
        const hex = rgbToHex(bestR * boost, bestG * boost, bestB * boost);
        setCachedColor(imageUrl, hex);
        resolve(hex);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

export function extractArtworkPalette(imageUrl?: string): Promise<ArtworkPalette> {
  if (!imageUrl) return Promise.resolve(DEFAULT_BURGUNDY_PALETTE);
  const cached = paletteCache.get(imageUrl);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(DEFAULT_BURGUNDY_PALETTE);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        canvas.width = 0;
        canvas.height = 0;
        const palette = buildArtworkPaletteFromPixels(data, size, size);
        setCachedPalette(imageUrl, palette);
        resolve(palette);
      } catch {
        resolve(DEFAULT_BURGUNDY_PALETTE);
      }
    };
    img.onerror = () => resolve(DEFAULT_BURGUNDY_PALETTE);
    img.src = imageUrl;
  });
}
