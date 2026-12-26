import type {
  RepeatMode,
  SubtitleCue,
  VideoHistoryEntry,
  VideoItem,
  VideoSettings,
  VideoSortOption,
} from '../types/media';
import { findActiveSubtitle } from './audioMath';

export const VIDEO_SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export const DEFAULT_VIDEO_SETTINGS: VideoSettings = {
  volume: 0.85,
  muted: false,
  playbackRate: 1,
  repeat: 'off',
  shuffle: false,
  subtitleStyle: {
    size: 'medium',
    color: '#FFFFFF',
    enabled: true,
  },
};

export function formatResolution(width?: number, height?: number): string {
  if (!width || !height || width <= 0 || height <= 0) return '';
  return `${Math.round(width)}×${Math.round(height)}`;
}

export function getResumeProgressPercent(video: Pick<VideoItem, 'lastPosition' | 'duration'>): number {
  if (!video.duration || video.duration <= 0 || !video.lastPosition || video.lastPosition <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, (video.lastPosition / video.duration) * 100));
}

export function getContinueWatchingVideos(videos: VideoItem[]): VideoItem[] {
  return videos
    .filter(
      (v) =>
        !v.missingFile &&
        v.duration > 2 &&
        v.lastPosition >= 1.5 &&
        v.lastPosition < v.duration - 1.5
    )
    .sort((a, b) => (b.lastPlayedAt ?? b.addedAt) - (a.lastPlayedAt ?? a.addedAt));
}

export function getRecentlyPlayedVideos(
  videos: VideoItem[],
  history: VideoHistoryEntry[]
): VideoItem[] {
  const map = new Map(videos.map((v) => [v.id, v]));
  const seen = new Set<string>();
  const result: VideoItem[] = [];
  for (const entry of history) {
    if (seen.has(entry.videoId)) continue;
    const video = map.get(entry.videoId);
    if (video) {
      seen.add(video.id);
      result.push(video);
    }
  }
  return result;
}

export function searchAndSortVideos(
  videos: VideoItem[],
  query: string,
  sortBy: VideoSortOption,
  folderFilter?: string | null
): VideoItem[] {
  const q = query.trim().toLowerCase();
  let filtered = videos;
  if (folderFilter) {
    filtered = filtered.filter((v) => v.folder === folderFilter);
  }
  if (q) {
    filtered = filtered.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.fileName.toLowerCase().includes(q) ||
        v.folder.toLowerCase().includes(q) ||
        v.format.toLowerCase().includes(q) ||
        formatResolution(v.width, v.height).toLowerCase().includes(q)
    );
  }

  const copy = [...filtered];
  switch (sortBy) {
    case 'title':
      return copy.sort((a, b) => a.title.localeCompare(b.title));
    case 'duration':
      return copy.sort((a, b) => (b.duration || 0) - (a.duration || 0));
    case 'size':
      return copy.sort((a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0));
    case 'lastPlayed':
      return copy.sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0));
    case 'recent':
    default:
      return copy.sort((a, b) => b.addedAt - a.addedAt);
  }
}

/**
 * Resolves the active subtitle cue applying a user-configurable sync offset in seconds.
 * Positive offset delays subtitle cues (shows them later); negative offset advances them.
 */
export function findActiveSubtitleWithOffset(
  cues: SubtitleCue[],
  currentTime: number,
  offsetSec = 0
): string {
  if (!cues.length) return '';
  const adjustedTime = currentTime - (Number.isFinite(offsetSec) ? offsetSec : 0);
  return findActiveSubtitle(cues, adjustedTime);
}

export function reorderIds(ids: string[], fromIndex: number, toIndex: number): string[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= ids.length ||
    toIndex >= ids.length ||
    fromIndex === toIndex
  ) {
    return ids;
  }
  const next = [...ids];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function getNextVideoIndex(
  currentIndex: number,
  length: number,
  repeat: RepeatMode,
  shuffle: boolean,
  rng: () => number = Math.random
): number {
  if (length <= 0) return -1;
  if (repeat === 'one') return Math.max(0, currentIndex);
  if (length === 1) return repeat === 'all' ? 0 : -1;
  if (shuffle) {
    let idx = Math.floor(rng() * length);
    if (idx === currentIndex) idx = (idx + 1) % length;
    return idx;
  }
  const next = currentIndex + 1;
  if (next < length) return next;
  return repeat === 'all' ? 0 : -1;
}

export function getPreviousVideoIndex(
  currentIndex: number,
  length: number,
  repeat: RepeatMode
): number {
  if (length <= 0) return -1;
  if (length === 1) return 0;
  const prev = currentIndex - 1;
  if (prev >= 0) return prev;
  return repeat === 'all' ? length - 1 : 0;
}

export function findExistingVideoMatch(
  existingVideos: VideoItem[],
  incoming: {
    fileName: string;
    sizeBytes: number;
    fingerprint?: string;
  }
): VideoItem | undefined {
  if (incoming.fingerprint) {
    const byFp = existingVideos.find(
      (v) => v.fingerprint && v.fingerprint === incoming.fingerprint
    );
    if (byFp) return byFp;
  }
  const lowerName = incoming.fileName.trim().toLowerCase();
  return existingVideos.find(
    (v) => v.fileName.trim().toLowerCase() === lowerName && v.sizeBytes === incoming.sizeBytes
  );
}
