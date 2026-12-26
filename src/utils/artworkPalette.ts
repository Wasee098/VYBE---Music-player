/**
 * Pure multi-color artwork palette generator for the VYBE Now Playing screen.
 * Preserves the vertical color distribution of album artwork (e.g. pink top -> black bottom)
 * while maintaining dark Spotify-inspired contrast for readable white controls.
 */

export interface ArtworkPalette {
  topColor: string;
  upperMidColor: string;
  lowerMidColor: string;
  bottomColor: string;
  lyricsPanelBg: string;
  lyricsHeaderBg: string;
  overlayOpacity: number; // 0.08 - 0.38 extra dark scrim for bright artwork readability
  gradientCss: string;
  isFallback: boolean;
}

export const DEFAULT_BURGUNDY_PALETTE: ArtworkPalette = {
  topColor: '#4D1020',
  upperMidColor: '#3B0D18',
  lowerMidColor: '#22080E',
  bottomColor: '#10090B',
  lyricsPanelBg: '#2B0C14',
  lyricsHeaderBg: '#6B1C2D',
  overlayOpacity: 0.1,
  gradientCss:
    'linear-gradient(180deg, #4D1020 0%, #3B0D18 32%, #22080E 64%, #10090B 100%)',
  isFallback: true,
};

interface RGB {
  r: number;
  g: number;
  b: number;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex({ r, g, b }: RGB): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => clampByte(v).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function luminance({ r, g, b }: RGB): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function saturation({ r, g, b }: RGB): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

function mixRgb(a: RGB, b: RGB, weightB: number): RGB {
  const w = Math.max(0, Math.min(1, weightB));
  return {
    r: a.r * (1 - w) + b.r * w,
    g: a.g * (1 - w) + b.g * w,
    b: a.b * (1 - w) + b.b * w,
  };
}

/**
 * Computes a representative color for a horizontal slice of RGBA pixels,
 * favoring slightly richer hues while staying faithful to very dark or bright regions.
 */
function sampleBandColor(
  data: Uint8ClampedArray | number[],
  width: number,
  rowStart: number,
  rowEnd: number
): RGB {
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let totalWeight = 0;

  for (let y = rowStart; y < rowEnd; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const a = data[idx + 3] ?? 255;
      if (a < 100) continue;
      const rgb: RGB = { r: data[idx], g: data[idx + 1], b: data[idx + 2] };
      const sat = saturation(rgb);
      const lum = luminance(rgb);
      // Slight preference for chromatic pixels so vivid artwork accents stay faithful
      const weight = 0.65 + sat * 1.45 + (lum > 0.1 && lum < 0.9 ? 0.25 : 0);
      sumR += rgb.r * weight;
      sumG += rgb.g * weight;
      sumB += rgb.b * weight;
      totalWeight += weight;
    }
  }

  if (totalWeight === 0) return { r: 77, g: 16, b: 32 };
  return {
    r: sumR / totalWeight,
    g: sumG / totalWeight,
    b: sumB / totalWeight,
  };
}

/**
 * Darkens overly bright colors enough to preserve crisp white text contrast
 * while keeping the artwork's hue and relative brightness mood intact.
 */
function toneForDarkPlayer(color: RGB, maxLum: number, minScale = 1): RGB {
  const lum = luminance(color);
  if (lum > maxLum && lum > 0) {
    const scale = maxLum / lum;
    return {
      r: color.r * scale,
      g: color.g * scale,
      b: color.b * scale,
    };
  }
  if (minScale !== 1) {
    return {
      r: color.r * minScale,
      g: color.g * minScale,
      b: color.b * minScale,
    };
  }
  return color;
}

const CHARCOAL_BASE: RGB = { r: 16, g: 12, b: 14 };
const WHITE_RGB: RGB = { r: 255, g: 255, b: 255 };

/**
 * Builds a vertical multi-stop gradient palette directly from raw RGBA image pixels.
 * Splits image into top, middle, and bottom bands to preserve spatial color layout
 * (e.g., pink top + black bottom -> pink-to-black vertical gradient).
 */
export function buildArtworkPaletteFromPixels(
  data: Uint8ClampedArray | number[],
  width: number,
  height: number
): ArtworkPalette {
  if (!data || width < 3 || height < 3 || data.length < width * height * 4) {
    return DEFAULT_BURGUNDY_PALETTE;
  }

  const r1 = Math.max(1, Math.floor(height / 3));
  const r2 = Math.max(r1 + 1, Math.floor((height * 2) / 3));

  const rawTop = sampleBandColor(data, width, 0, r1);
  const rawMid = sampleBandColor(data, width, r1, r2);
  const rawBot = sampleBandColor(data, width, r2, height);

  const avgLum = (luminance(rawTop) + luminance(rawMid) + luminance(rawBot)) / 3;

  // Keep overall hue relationship while clamping luminance for AMOLED-friendly white text contrast
  const topTone = toneForDarkPlayer(rawTop, 0.52);
  const upperMidTone = toneForDarkPlayer(mixRgb(rawTop, rawMid, 0.55), 0.42);
  const lowerMidTone = toneForDarkPlayer(mixRgb(rawMid, rawBot, 0.6), 0.24);
  const bottomTone = mixRgb(toneForDarkPlayer(rawBot, 0.14), CHARCOAL_BASE, 0.58);

  // Lyrics panel matches artwork's primary hue (deep card + slightly brighter header)
  const panelSeed = saturation(rawTop) >= saturation(rawMid) ? topTone : toneForDarkPlayer(rawMid, 0.42);
  const lyricsPanelRgb = mixRgb(panelSeed, CHARCOAL_BASE, 0.46);
  const lyricsHeaderRgb = mixRgb(toneForDarkPlayer(panelSeed, 0.58), WHITE_RGB, 0.1);

  const overlayOpacity =
    avgLum > 0.65 ? 0.34 : avgLum > 0.45 ? 0.22 : avgLum > 0.25 ? 0.14 : 0.08;

  const topColor = rgbToHex(topTone);
  const upperMidColor = rgbToHex(upperMidTone);
  const lowerMidColor = rgbToHex(lowerMidTone);
  const bottomColor = rgbToHex(bottomTone);

  return {
    topColor,
    upperMidColor,
    lowerMidColor,
    bottomColor,
    lyricsPanelBg: rgbToHex(lyricsPanelRgb),
    lyricsHeaderBg: rgbToHex(lyricsHeaderRgb),
    overlayOpacity,
    gradientCss: `linear-gradient(180deg, ${topColor} 0%, ${upperMidColor} 32%, ${lowerMidColor} 66%, ${bottomColor} 100%)`,
    isFallback: false,
  };
}
