import type { AudioTrack, LyricLine, RepeatMode, SmartPlaylistRule, SubtitleCue, TitleDisplayMode } from '../types/media';

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  const paddedSecs = secs.toString().padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mins.toString().padStart(2, '0')}:${paddedSecs}`;
  }
  return `${mins}:${paddedSecs}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function clampSeek(time: number, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  if (!Number.isFinite(time) || time < 0) return 0;
  if (time > duration) return duration;
  return time;
}

export function detectAudioFormat(fileName: string, mimeType = ''): string {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'webm'].includes(ext)) {
    return ext.toUpperCase();
  }
  if (mimeType.includes('flac')) return 'FLAC';
  if (mimeType.includes('wav')) return 'WAV';
  if (mimeType.includes('mpeg')) return 'MP3';
  if (mimeType.includes('aac') || mimeType.includes('mp4')) return 'AAC';
  if (mimeType.includes('ogg')) return 'OGG';
  return 'AUDIO';
}

export function detectVideoFormat(fileName: string, mimeType = ''): string {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (['mp4', 'mkv', 'avi', 'mov', 'webm', 'm4v'].includes(ext)) {
    return ext.toUpperCase();
  }
  if (mimeType.includes('webm')) return 'WEBM';
  if (mimeType.includes('quicktime')) return 'MOV';
  if (mimeType.includes('x-matroska')) return 'MKV';
  if (mimeType.includes('avi')) return 'AVI';
  return 'MP4';
}

/**
 * Extracts the exact display title from a local file name:
 * - Removes only the final file extension (preserves inner dots like "3a.m.mp3" -> "3a.m").
 * - Trims leading/trailing whitespace and collapses redundant internal spaces.
 * - Never strips underscores, dashes, or overrides with ID3 metadata.
 */
export function extractFileNameTitle(fileName: string): string {
  const baseName = fileName.split(/[\\/]/).pop() ?? fileName;
  const trimmed = baseName.trim();
  if (!trimmed) return 'Untitled Track';
  // Strip only the final extension (keep leading dot for dotfiles without another dot)
  const lastDot = trimmed.lastIndexOf('.');
  const withoutExt = lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed;
  const cleaned = withoutExt.replace(/\s+/g, ' ').trim();
  return cleaned || 'Untitled Track';
}

export function cleanFileNameToTitle(fileName: string): { title: string; artist: string } {
  const title = extractFileNameTitle(fileName);
  const withoutExt = title.replace(/_/g, ' ').trim();
  const dashSplit = withoutExt.split(/\s+-\s+/);
  if (dashSplit.length >= 2) {
    return {
      artist: dashSplit[0].trim() || 'Unknown Artist',
      title,
    };
  }
  return {
    title,
    artist: 'Local Artist',
  };
}

export function resolveTrackTitle(
  track: Pick<AudioTrack, 'fileName' | 'displayFileName' | 'id3Title' | 'customTitle' | 'title'>,
  mode: TitleDisplayMode = 'filename'
): string {
  const fileTitle = track.fileName
    ? extractFileNameTitle(track.fileName)
    : track.displayFileName?.trim() || '';
  const id3 = track.id3Title?.trim() || '';
  const custom = track.customTitle?.trim() || '';

  if (mode === 'id3') {
    return id3 || custom || fileTitle || track.title || 'Untitled Track';
  }
  return custom || fileTitle || track.title || 'Untitled Track';
}

/**
 * Migrates a stored AudioTrack record to the separated filename/ID3 schema.
 * Preserves legacy embedded ID3 title inside `id3Title` if the old cached `title`
 * differed from the actual filename, then recomputes `title` for the active preference.
 */
export function migrateTrackRecord(
  track: AudioTrack,
  mode: TitleDisplayMode = 'filename'
): { track: AudioTrack; changed: boolean } {
  const displayFileName = extractFileNameTitle(track.fileName);
  const legacyTitle = typeof track.title === 'string' ? track.title.trim() : '';
  const hasExplicitId3 = typeof track.id3Title === 'string' && track.id3Title.trim().length > 0;
  const hasCustom = typeof track.customTitle === 'string' && track.customTitle.trim().length > 0;

  let nextId3Title = hasExplicitId3 ? track.id3Title!.trim() : undefined;
  // Recover embedded ID3 title from legacy records where `title` had been overwritten by ID3 metadata
  if (!nextId3Title && !hasCustom && legacyTitle && legacyTitle !== displayFileName) {
    nextId3Title = legacyTitle;
  }

  const nextBase: AudioTrack = {
    ...track,
    displayFileName,
    id3Title: nextId3Title,
  };
  const nextTitle = resolveTrackTitle(nextBase, mode);
  const changed =
    track.title !== nextTitle ||
    track.displayFileName !== displayFileName ||
    track.id3Title !== nextId3Title;

  return {
    track: changed ? { ...nextBase, title: nextTitle } : track,
    changed,
  };
}

export function applyTitleDisplayMode(
  tracks: AudioTrack[],
  mode: TitleDisplayMode
): AudioTrack[] {
  let anyChanged = false;
  const next = tracks.map((t) => {
    const resolved = resolveTrackTitle(t, mode);
    if (resolved !== t.title) {
      anyChanged = true;
      return { ...t, title: resolved };
    }
    return t;
  });
  return anyChanged ? next : tracks;
}

export function findExistingTrackMatch(
  existingTracks: AudioTrack[],
  incoming: {
    fileName: string;
    sizeBytes: number;
    fingerprint?: string;
    id3Title?: string;
  }
): AudioTrack | undefined {
  const lowerName = incoming.fileName.trim().toLowerCase();

  // 1. Exact binary content fingerprint (handles renamed files cleanly)
  if (incoming.fingerprint) {
    const byFingerprint = existingTracks.find(
      (t) => t.fingerprint && t.fingerprint === incoming.fingerprint
    );
    if (byFingerprint) return byFingerprint;
  }

  // 2. Same filename + same file size (handles re-importing missing/existing files)
  const byNameAndSize = existingTracks.find(
    (t) => t.fileName.trim().toLowerCase() === lowerName && t.sizeBytes === incoming.sizeBytes
  );
  if (byNameAndSize) return byNameAndSize;

  // 3. Legacy track without fingerprint yet: same file size + same non-empty embedded ID3 title
  if (incoming.id3Title && incoming.id3Title.trim().length > 0) {
    const normId3 = incoming.id3Title.trim();
    const byLegacyId3 = existingTracks.find(
      (t) =>
        !t.fingerprint &&
        t.sizeBytes === incoming.sizeBytes &&
        t.id3Title?.trim() === normId3
    );
    if (byLegacyId3) return byLegacyId3;
  }

  return undefined;
}

export function getNextQueueIndex(
  currentIndex: number,
  queueLength: number,
  repeat: RepeatMode,
  shuffle: boolean,
  rng: () => number = Math.random
): number {
  if (queueLength <= 0) return -1;
  if (queueLength === 1) {
    return repeat === 'off' ? -1 : 0;
  }
  if (repeat === 'one') {
    return currentIndex;
  }
  if (shuffle) {
    let candidate = Math.floor(rng() * queueLength);
    if (candidate === currentIndex) {
      candidate = (candidate + 1) % queueLength;
    }
    return candidate;
  }
  const next = currentIndex + 1;
  if (next < queueLength) return next;
  return repeat === 'all' ? 0 : -1;
}

export function getPreviousQueueIndex(
  currentIndex: number,
  queueLength: number,
  repeat: RepeatMode
): number {
  if (queueLength <= 0) return -1;
  if (queueLength === 1) return 0;
  const prev = currentIndex - 1;
  if (prev >= 0) return prev;
  return repeat === 'all' ? queueLength - 1 : 0;
}

export function filterSmartPlaylist(tracks: AudioTrack[], rule: SmartPlaylistRule): AudioTrack[] {
  switch (rule) {
    case 'favorites':
      return tracks.filter((t) => t.favorite);
    case 'recently-played':
      return [...tracks]
        .filter((t) => typeof t.lastPlayedAt === 'number')
        .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0));
    case 'most-played':
      return [...tracks]
        .filter((t) => t.playCount > 0)
        .sort((a, b) => b.playCount - a.playCount);
    case 'recently-added':
      return [...tracks].sort((a, b) => b.addedAt - a.addedAt);
    case 'lossless-hq':
      return tracks.filter((t) => ['FLAC', 'WAV', 'AAC', 'M4A'].includes(t.format.toUpperCase()));
    default:
      return tracks;
  }
}

export function parseLyrics(raw: string): LyricLine[] {
  if (!raw || !raw.trim()) return [];
  const lines = raw.split(/\r?\n/);
  const result: LyricLine[] = [];
  const lrcRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/;

  let hasTimestamps = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(lrcRegex);
    if (match) {
      hasTimestamps = true;
      const mins = Number.parseInt(match[1], 10);
      const secs = Number.parseInt(match[2], 10);
      const msRaw = match[3] ?? '0';
      const frac = Number.parseInt(msRaw.padEnd(3, '0').slice(0, 3), 10) / 1000;
      result.push({
        time: mins * 60 + secs + frac,
        text: match[4].trim(),
      });
    } else if (!trimmed.startsWith('[')) {
      result.push({ time: -1, text: trimmed });
    }
  }

  if (hasTimestamps) {
    return result.filter((l) => l.time >= 0).sort((a, b) => a.time - b.time);
  }
  return result;
}

export function findActiveLyricIndex(lines: LyricLine[], currentTime: number): number {
  if (!lines.length || lines.every((l) => l.time < 0)) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].time <= currentTime + 0.15) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

function parseTimestamp(ts: string): number {
  const cleaned = ts.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    return (
      Number.parseFloat(parts[0]) * 3600 +
      Number.parseFloat(parts[1]) * 60 +
      Number.parseFloat(parts[2])
    );
  }
  if (parts.length === 2) {
    return Number.parseFloat(parts[0]) * 60 + Number.parseFloat(parts[1]);
  }
  return 0;
}

export function parseSubtitles(raw: string): SubtitleCue[] {
  if (!raw || !raw.trim()) return [];
  const normalized = raw.replace(/\r\n/g, '\n').replace(/^WEBVTT[^\n]*\n+/i, '');
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const timingIndex = lines.findIndex((l) => l.includes('-->'));
    if (timingIndex === -1) continue;
    const [startRaw, endRaw] = lines[timingIndex].split('-->');
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp(endRaw.trim().split(/\s+/)[0]);
    const text = lines.slice(timingIndex + 1).join('\n').trim();
    if (text && Number.isFinite(start) && Number.isFinite(end)) {
      cues.push({ start, end, text });
    }
  }
  return cues;
}

export function findActiveSubtitle(cues: SubtitleCue[], currentTime: number): string {
  for (const cue of cues) {
    if (currentTime >= cue.start && currentTime <= cue.end) {
      return cue.text;
    }
  }
  return '';
}

export function searchTracks(tracks: AudioTrack[], query: string): AudioTrack[] {
  const q = query.trim().toLowerCase();
  if (!q) return tracks;
  return tracks.filter(
    (t) =>
      t.title.toLowerCase().includes(q) ||
      t.fileName.toLowerCase().includes(q) ||
      (t.displayFileName?.toLowerCase().includes(q) ?? false) ||
      (t.id3Title?.toLowerCase().includes(q) ?? false) ||
      t.artist.toLowerCase().includes(q) ||
      t.album.toLowerCase().includes(q) ||
      t.genre.toLowerCase().includes(q) ||
      t.folder.toLowerCase().includes(q) ||
      t.format.toLowerCase().includes(q)
  );
}
