import type { AudioTrack } from '../types/media';

export const DEFAULT_MAX_NATIVE_QUEUE = 500;
export const MAX_EMBEDDED_ARTWORK_BASE64_LEN = 350_000; // ~256 KB decoded image cap

export interface WindowedQueueResult<T> {
  items: T[];
  startIndex: number;
}

/**
 * Keeps the native playback queue bounded around the target track while preserving
 * exact queue order and start index. Small queues (<= maxItems) are returned unchanged.
 */
export function buildWindowedNativeQueue<T extends { id: string }>(
  items: T[],
  targetId: string,
  maxItems = DEFAULT_MAX_NATIVE_QUEUE
): WindowedQueueResult<T> {
  const safeMax = Math.max(1, Math.floor(maxItems));
  const targetIdx = items.findIndex((item) => item.id === targetId);
  if (targetIdx < 0 || items.length === 0) {
    return { items: [], startIndex: -1 };
  }
  if (items.length <= safeMax) {
    return { items, startIndex: targetIdx };
  }

  const half = Math.floor(safeMax / 2);
  let start = Math.max(0, targetIdx - half);
  let end = start + safeMax;
  if (end > items.length) {
    end = items.length;
    start = Math.max(0, end - safeMax);
  }
  return {
    items: items.slice(start, end),
    startIndex: targetIdx - start,
  };
}

/**
 * Resolves native Media3 artwork metadata while preserving user/embedded artwork
 * and avoiding shipping large base64 images for inactive queue items.
 */
export function resolveNativeArtworkPayload(
  track: Pick<AudioTrack, 'artworkUrl' | 'nativeArtworkUri'>,
  isActiveTrack: boolean
): { artworkUri?: string; artworkDataBase64?: string } {
  const nativeUri = track.nativeArtworkUri?.trim();
  if (nativeUri && (nativeUri.startsWith('content://') || nativeUri.startsWith('file://'))) {
    return { artworkUri: nativeUri };
  }

  const webUrl = track.artworkUrl?.trim();
  if (!webUrl) return {};

  if (webUrl.startsWith('content://') || webUrl.startsWith('file://')) {
    return { artworkUri: webUrl };
  }

  if (isActiveTrack && webUrl.startsWith('data:image/')) {
    const commaIdx = webUrl.indexOf(',');
    if (commaIdx > 0 && webUrl.slice(0, commaIdx).includes(';base64')) {
      const base64 = webUrl.slice(commaIdx + 1).trim();
      if (base64.length > 0 && base64.length <= MAX_EMBEDDED_ARTWORK_BASE64_LEN) {
        return { artworkDataBase64: base64 };
      }
    }
  }

  return {};
}

/**
 * Prevents dual Web/native MediaSession conflicts on Android:
 * Web navigator.mediaSession is only active when native Media3 playback is NOT active.
 */
export function shouldUseWebMediaSession(
  isNativeAvailable: boolean,
  isNativePlaybackActive: boolean
): boolean {
  return !isNativeAvailable || !isNativePlaybackActive;
}
