import type { PerformanceProfile } from '../types/media';

export interface PerformanceProfileOption {
  id: PerformanceProfile;
  label: string;
  description: string;
}

export const PERFORMANCE_PROFILES: PerformanceProfileOption[] = [
  {
    id: 'battery-saver',
    label: 'Battery Saver',
    description: 'Minimal animations, lighter thumbnails, and reduced background activity.',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Smooth interface with moderate visual effects (default).',
  },
  {
    id: 'performance',
    label: 'Performance',
    description: 'Minimal visual effects for the fastest response and lowest resource usage.',
  },
];

export interface EffectivePerfConfig {
  profile: PerformanceProfile;
  lowEndActive: boolean;
  dataPerfAttr: 'battery-saver' | 'balanced' | 'performance';
  enableBlur: boolean;
  enableAnimations: boolean;
  enableVisualizer: boolean;
  enableVinylSpin: boolean;
  enableDynamicAccent: boolean;
  enableHoverScale: boolean;
  useMinimalShadows: boolean;
  useSimpleBackground: boolean;
  extractVideoThumbnails: boolean;
  showVideoThumbnails: boolean;
  thumbnailMaxWidth: number;
  thumbnailQuality: number;
  visualizerFps: number;
  visualizerDpr: number;
  visualizerBins: number;
  timeUpdateMinIntervalMs: number;
  searchDebounceMs: number;
  pageSize: number;
}

export interface DeviceHints {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  userAgent?: string;
}

export function normalizePerformanceProfile(value: unknown): PerformanceProfile {
  if (value === 'battery-saver' || value === 'performance' || value === 'balanced') {
    return value;
  }
  return 'balanced';
}

/**
 * Resolves concrete runtime rendering and media budgets from the active
 * performance profile plus optional Redmi 9A / Low-End Device Mode override.
 */
export function resolveEffectivePerfConfig(
  profile: PerformanceProfile,
  lowEndDeviceMode: boolean,
  lowRamMode = false
): EffectivePerfConfig {
  const safeProfile = normalizePerformanceProfile(profile);
  const lowEndActive = Boolean(lowEndDeviceMode);

  if (lowEndActive) {
    return {
      profile: safeProfile,
      lowEndActive: true,
      dataPerfAttr: 'performance',
      enableBlur: false,
      enableAnimations: false,
      enableVisualizer: false,
      enableVinylSpin: false,
      enableDynamicAccent: false,
      enableHoverScale: false,
      useMinimalShadows: true,
      useSimpleBackground: true,
      extractVideoThumbnails: false,
      showVideoThumbnails: false,
      thumbnailMaxWidth: 220,
      thumbnailQuality: 0.6,
      visualizerFps: 10,
      visualizerDpr: 1,
      visualizerBins: 16,
      timeUpdateMinIntervalMs: 750,
      searchDebounceMs: 260,
      pageSize: 25,
    };
  }

  if (safeProfile === 'performance') {
    return {
      profile: 'performance',
      lowEndActive: false,
      dataPerfAttr: 'performance',
      enableBlur: false,
      enableAnimations: false,
      enableVisualizer: true,
      enableVinylSpin: false,
      enableDynamicAccent: false,
      enableHoverScale: false,
      useMinimalShadows: true,
      useSimpleBackground: true,
      extractVideoThumbnails: true,
      showVideoThumbnails: true,
      thumbnailMaxWidth: 260,
      thumbnailQuality: 0.64,
      visualizerFps: 12,
      visualizerDpr: 1,
      visualizerBins: 20,
      timeUpdateMinIntervalMs: 500,
      searchDebounceMs: 200,
      pageSize: 40,
    };
  }

  if (safeProfile === 'battery-saver') {
    return {
      profile: 'battery-saver',
      lowEndActive: false,
      dataPerfAttr: 'battery-saver',
      enableBlur: false,
      enableAnimations: false,
      enableVisualizer: !lowRamMode,
      enableVinylSpin: false,
      enableDynamicAccent: false,
      enableHoverScale: false,
      useMinimalShadows: true,
      useSimpleBackground: true,
      extractVideoThumbnails: true,
      showVideoThumbnails: true,
      thumbnailMaxWidth: 240,
      thumbnailQuality: 0.62,
      visualizerFps: 10,
      visualizerDpr: 1,
      visualizerBins: 20,
      timeUpdateMinIntervalMs: 650,
      searchDebounceMs: 240,
      pageSize: 30,
    };
  }

  // Balanced (default) — crisp Spotify-inspired look with smart Intel UHD / mobile guardrails
  return {
    profile: 'balanced',
    lowEndActive: false,
    dataPerfAttr: 'balanced',
    enableBlur: !lowRamMode,
    enableAnimations: !lowRamMode,
    enableVisualizer: true,
    enableVinylSpin: !lowRamMode,
    enableDynamicAccent: true,
    enableHoverScale: !lowRamMode,
    useMinimalShadows: lowRamMode,
    useSimpleBackground: lowRamMode,
    extractVideoThumbnails: true,
    showVideoThumbnails: true,
    thumbnailMaxWidth: 320,
    thumbnailQuality: 0.7,
    visualizerFps: lowRamMode ? 12 : 24,
    visualizerDpr: lowRamMode ? 1 : 1.5,
    visualizerBins: lowRamMode ? 24 : 32,
    timeUpdateMinIntervalMs: lowRamMode ? 500 : 250,
    searchDebounceMs: 180,
    pageSize: lowRamMode ? 35 : 50,
  };
}

/**
 * Pure helper to check whether a device likely benefits from Low-End Device Mode
 * (e.g., Xiaomi Redmi 9A: Android 10, 2-3GB RAM, Helio G25 / PowerVR GE8320).
 */
export function shouldSuggestLowEndMode(hints: DeviceHints): boolean {
  if (typeof hints.deviceMemory === 'number' && hints.deviceMemory > 0 && hints.deviceMemory <= 3) {
    return true;
  }
  const ua = (hints.userAgent ?? '').toLowerCase();
  const isOlderAndroid = /android\s+(?:[5-9]|10)\b/.test(ua);
  if (isOlderAndroid && (hints.hardwareConcurrency ?? 8) <= 8) {
    return true;
  }
  if (/redmi\s*9a|m2006c3l|helio\s*g25/.test(ua)) {
    return true;
  }
  return false;
}

export function paginateItems<T>(items: T[], visibleCount: number): {
  visible: T[];
  hasMore: boolean;
  remaining: number;
} {
  const safeCount = Math.max(1, visibleCount);
  if (items.length <= safeCount) {
    return { visible: items, hasMore: false, remaining: 0 };
  }
  return {
    visible: items.slice(0, safeCount),
    hasMore: true,
    remaining: items.length - safeCount,
  };
}

export function applyPerformanceToDocument(config: EffectivePerfConfig): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.perf = config.dataPerfAttr;
  if (config.lowEndActive) {
    root.dataset.lowEnd = 'true';
  } else {
    delete root.dataset.lowEnd;
  }
}

export function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.setTimeout(resolve, 0);
    } else {
      resolve();
    }
  });
}
