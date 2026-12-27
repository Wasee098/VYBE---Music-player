import type { AudioTrack, TitleDisplayMode, VideoItem } from '../types/media';
import {
  detectAudioFormat,
  detectVideoFormat,
  extractFileNameTitle,
  resolveTrackTitle,
} from './audioMath';

/**
 * Lightweight metadata record returned by Android's MediaStore scanner.
 * Never carries file contents or Base64 data.
 */
export interface MediaStoreEntry {
  id?: string;
  uri: string;
  name: string;
  title?: string;
  mimeType?: string;
  size: number;
  /** Duration in milliseconds as reported by Android MediaStore. */
  duration?: number;
  /** Last modified timestamp in epoch milliseconds. */
  dateModified?: number;
  folder?: string;
  artist?: string;
  album?: string;
  albumId?: string;
  artworkUri?: string;
  width?: number;
  height?: number;
  mediaType: 'audio' | 'video';
}

export interface MediaIndexDiffResult<T> {
  nextItems: T[];
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  changed: boolean;
}

export interface MediaIndexDiffOptions {
  /** If false, skip marking existing MediaStore entries as missing (e.g. partial permission grant). */
  allowRemovals?: boolean;
  now?: number;
  idFactory?: (prefix: string, entry: MediaStoreEntry, index: number) => string;
}

function normalizeDurationSec(durationMs?: number): number {
  if (!Number.isFinite(durationMs) || !durationMs || durationMs <= 0) return 0;
  return Math.round((durationMs / 1000) * 100) / 100;
}

function normalizeFolder(folder?: string, fallback = 'Internal Storage'): string {
  const cleaned = (folder ?? '').trim().replace(/\/+$/, '').trim();
  return cleaned || fallback;
}

function normalizeTag(value?: string): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === '<unknown>') return '';
  return trimmed;
}

function defaultIdFactory(prefix: string, entry: MediaStoreEntry, index: number): string {
  const safeId = (entry.id ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (safeId) return `ms-${prefix}-${safeId}`;
  return `ms-${prefix}-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
}

function makeNameSizeKey(fileName: string, sizeBytes: number): string {
  return `${fileName.trim().toLowerCase()}::${Math.max(0, Math.floor(sizeBytes || 0))}`;
}

function sanitizeNativeAudioArtwork(artworkUri?: string): string | undefined {
  // content:// album art URIs aren't directly loadable as <img src> in WebView without conversion;
  // keep WebView artworkUrl restricted to web-safe schemes.
  if (!artworkUri) return undefined;
  if (
    artworkUri.startsWith('data:') ||
    artworkUri.startsWith('http://') ||
    artworkUri.startsWith('https://') ||
    artworkUri.startsWith('blob:')
  ) {
    return artworkUri;
  }
  return undefined;
}

function sanitizeNativeArtworkUri(artworkUri?: string): string | undefined {
  if (!artworkUri) return undefined;
  const trimmed = artworkUri.trim();
  if (trimmed.startsWith('content://') || trimmed.startsWith('file://')) {
    return trimmed;
  }
  return undefined;
}

/**
 * Pure incremental diff for Android MediaStore audio metadata.
 * - Matches existing tracks by exact `nativeUri` first, then `fileName + sizeBytes`.
 * - Preserves all user-owned data (id, favorite, playCount, lastPlayedAt, customTitle, lyrics, artworkUrl, blobStored).
 * - Never touches `blob`/`saf` items when checking for missing files.
 * - Returns the exact `existingTracks` reference when `changed === false`.
 */
export function diffMediaStoreAudio(
  existingTracks: AudioTrack[],
  entries: MediaStoreEntry[],
  titleMode: TitleDisplayMode = 'filename',
  options: MediaIndexDiffOptions = {}
): MediaIndexDiffResult<AudioTrack> {
  const allowRemovals = options.allowRemovals ?? true;
  const now = options.now ?? Date.now();
  const makeId = options.idFactory ?? defaultIdFactory;

  const audioEntries = entries.filter((e) => e.mediaType === 'audio' && e.uri && e.name);

  const byUri = new Map<string, number>();
  const byNameSize = new Map<string, number[]>();
  for (let i = 0; i < existingTracks.length; i += 1) {
    const t = existingTracks[i];
    if (t.nativeUri && !byUri.has(t.nativeUri)) {
      byUri.set(t.nativeUri, i);
    }
    const key = makeNameSizeKey(t.fileName, t.sizeBytes);
    const list = byNameSize.get(key);
    if (list) list.push(i);
    else byNameSize.set(key, [i]);
  }

  const matchedExistingIndices = new Set<number>();
  const updatedByIndex = new Map<number, AudioTrack>();
  const createdTracks: AudioTrack[] = [];

  let added = 0;
  let updated = 0;
  let unchanged = 0;

  for (let i = 0; i < audioEntries.length; i += 1) {
    const entry = audioEntries[i];
    const sizeBytes = Math.max(0, Math.floor(entry.size || 0));
    const durationSec = normalizeDurationSec(entry.duration);
    const dateModified =
      Number.isFinite(entry.dateModified) && (entry.dateModified ?? 0) > 0
        ? Math.floor(entry.dateModified!)
        : undefined;
    const folder = normalizeFolder(entry.folder, 'Internal Storage');
    const mimeType = entry.mimeType?.trim() || 'audio/mpeg';
    const format = detectAudioFormat(entry.name, mimeType);
    const displayFileName = extractFileNameTitle(entry.name);
    const rawTitle = normalizeTag(entry.title);
    const artist = normalizeTag(entry.artist);
    const album = normalizeTag(entry.album);
    const mediaStoreId = entry.id?.trim() || undefined;

    let matchIdx: number | undefined;
    const uriIdx = byUri.get(entry.uri);
    if (uriIdx !== undefined && !matchedExistingIndices.has(uriIdx)) {
      matchIdx = uriIdx;
    } else {
      const candidates = byNameSize.get(makeNameSizeKey(entry.name, sizeBytes));
      if (candidates) {
        matchIdx = candidates.find((idx) => !matchedExistingIndices.has(idx));
      }
    }

    if (matchIdx !== undefined) {
      matchedExistingIndices.add(matchIdx);
      const prev = existingTracks[matchIdx];
      const nextId3Title = rawTitle || prev.id3Title;
      const nextArtist = artist || prev.artist || 'Local Artist';
      const nextAlbum = album || prev.album || 'Local Library';
      const nextDuration = durationSec > 0 ? durationSec : prev.duration;
      const nextArtwork = prev.artworkUrl ?? sanitizeNativeAudioArtwork(entry.artworkUri);
      const nextNativeArtworkUri = sanitizeNativeArtworkUri(entry.artworkUri) ?? prev.nativeArtworkUri;
      const nextSource = prev.blobStored ? (prev.source ?? 'blob') : (prev.source ?? 'mediastore');
      const nextMissing = false;

      const candidateBase: AudioTrack = {
        ...prev,
        fileName: entry.name,
        displayFileName,
        id3Title: nextId3Title,
        artist: nextArtist,
        album: nextAlbum,
        duration: nextDuration,
        folder,
        mimeType,
        format,
        sizeBytes,
        artworkUrl: nextArtwork,
        nativeUri: entry.uri,
        nativeArtworkUri: nextNativeArtworkUri,
        source: nextSource,
        dateModified: dateModified ?? prev.dateModified,
        mediaStoreId: mediaStoreId ?? prev.mediaStoreId,
        missingFile: nextMissing,
      };
      const resolvedTitle = resolveTrackTitle(candidateBase, titleMode);

      const isModified =
        prev.title !== resolvedTitle ||
        prev.fileName !== candidateBase.fileName ||
        prev.displayFileName !== candidateBase.displayFileName ||
        prev.id3Title !== candidateBase.id3Title ||
        prev.artist !== candidateBase.artist ||
        prev.album !== candidateBase.album ||
        prev.duration !== candidateBase.duration ||
        prev.folder !== candidateBase.folder ||
        prev.mimeType !== candidateBase.mimeType ||
        prev.format !== candidateBase.format ||
        prev.sizeBytes !== candidateBase.sizeBytes ||
        prev.artworkUrl !== candidateBase.artworkUrl ||
        prev.nativeUri !== candidateBase.nativeUri ||
        prev.nativeArtworkUri !== candidateBase.nativeArtworkUri ||
        prev.source !== candidateBase.source ||
        prev.dateModified !== candidateBase.dateModified ||
        prev.mediaStoreId !== candidateBase.mediaStoreId ||
        prev.missingFile !== nextMissing;

      if (isModified) {
        updatedByIndex.set(matchIdx, { ...candidateBase, title: resolvedTitle });
        updated += 1;
      } else {
        unchanged += 1;
      }
      continue;
    }

    const baseId = makeId('a', entry, i);
    const createdBase: AudioTrack = {
      id: baseId,
      title: displayFileName,
      artist: artist || 'Local Artist',
      album: album || 'Local Library',
      genre: 'Local Audio',
      duration: durationSec,
      folder,
      fileName: entry.name,
      displayFileName,
      id3Title: rawTitle || undefined,
      mimeType,
      format,
      sizeBytes,
      artworkUrl: sanitizeNativeAudioArtwork(entry.artworkUri),
      favorite: false,
      playCount: 0,
      addedAt: now,
      blobStored: false,
      missingFile: false,
      nativeUri: entry.uri,
      nativeArtworkUri: sanitizeNativeArtworkUri(entry.artworkUri),
      source: 'mediastore',
      dateModified,
      mediaStoreId,
    };
    createdTracks.push({
      ...createdBase,
      title: resolveTrackTitle(createdBase, titleMode),
    });
    added += 1;
  }

  let removed = 0;
  if (allowRemovals) {
    for (let i = 0; i < existingTracks.length; i += 1) {
      if (matchedExistingIndices.has(i)) continue;
      const t = existingTracks[i];
      if (t.source === 'mediastore' && !t.blobStored && !t.missingFile) {
        updatedByIndex.set(i, { ...t, missingFile: true });
        removed += 1;
      }
    }
  }

  const changed = added > 0 || updated > 0 || removed > 0;
  if (!changed) {
    return { nextItems: existingTracks, added, updated, unchanged, removed, changed: false };
  }

  const mapped = existingTracks.map((t, idx) => updatedByIndex.get(idx) ?? t);
  const nextItems = createdTracks.length > 0 ? [...createdTracks, ...mapped] : mapped;
  return { nextItems, added, updated, unchanged, removed, changed: true };
}

/**
 * Pure incremental diff for Android MediaStore video metadata.
 * - Matches existing videos by exact `nativeUri` first, then `fileName + sizeBytes`.
 * - Preserves all user-owned data (id, favorite, playCount, lastPlayedAt, lastPosition, subtitleText, subtitleName, subtitleOffset, posterUrl, blobStored).
 * - Never touches `blob`/`saf` items when checking for missing files.
 * - Returns the exact `existingVideos` reference when `changed === false`.
 */
export function diffMediaStoreVideos(
  existingVideos: VideoItem[],
  entries: MediaStoreEntry[],
  options: MediaIndexDiffOptions = {}
): MediaIndexDiffResult<VideoItem> {
  const allowRemovals = options.allowRemovals ?? true;
  const now = options.now ?? Date.now();
  const makeId = options.idFactory ?? defaultIdFactory;

  const videoEntries = entries.filter((e) => e.mediaType === 'video' && e.uri && e.name);

  const byUri = new Map<string, number>();
  const byNameSize = new Map<string, number[]>();
  for (let i = 0; i < existingVideos.length; i += 1) {
    const v = existingVideos[i];
    if (v.nativeUri && !byUri.has(v.nativeUri)) {
      byUri.set(v.nativeUri, i);
    }
    const key = makeNameSizeKey(v.fileName, v.sizeBytes);
    const list = byNameSize.get(key);
    if (list) list.push(i);
    else byNameSize.set(key, [i]);
  }

  const matchedExistingIndices = new Set<number>();
  const updatedByIndex = new Map<number, VideoItem>();
  const createdVideos: VideoItem[] = [];

  let added = 0;
  let updated = 0;
  let unchanged = 0;

  for (let i = 0; i < videoEntries.length; i += 1) {
    const entry = videoEntries[i];
    const sizeBytes = Math.max(0, Math.floor(entry.size || 0));
    const durationSec = normalizeDurationSec(entry.duration);
    const dateModified =
      Number.isFinite(entry.dateModified) && (entry.dateModified ?? 0) > 0
        ? Math.floor(entry.dateModified!)
        : undefined;
    const folder = normalizeFolder(entry.folder, 'Internal Storage');
    const mimeType = entry.mimeType?.trim() || 'video/mp4';
    const format = detectVideoFormat(entry.name, mimeType);
    const title = extractFileNameTitle(entry.name);
    const width = Number.isFinite(entry.width) && (entry.width ?? 0) > 0 ? Math.floor(entry.width!) : undefined;
    const height = Number.isFinite(entry.height) && (entry.height ?? 0) > 0 ? Math.floor(entry.height!) : undefined;
    const mediaStoreId = entry.id?.trim() || undefined;

    let matchIdx: number | undefined;
    const uriIdx = byUri.get(entry.uri);
    if (uriIdx !== undefined && !matchedExistingIndices.has(uriIdx)) {
      matchIdx = uriIdx;
    } else {
      const candidates = byNameSize.get(makeNameSizeKey(entry.name, sizeBytes));
      if (candidates) {
        matchIdx = candidates.find((idx) => !matchedExistingIndices.has(idx));
      }
    }

    if (matchIdx !== undefined) {
      matchedExistingIndices.add(matchIdx);
      const prev = existingVideos[matchIdx];
      const nextDuration = durationSec > 0 ? durationSec : prev.duration;
      const nextWidth = width ?? prev.width;
      const nextHeight = height ?? prev.height;
      const nextSource = prev.blobStored ? (prev.source ?? 'blob') : (prev.source ?? 'mediastore');
      const nextMissing = false;

      const candidate: VideoItem = {
        ...prev,
        title,
        fileName: entry.name,
        folder,
        mimeType,
        format,
        sizeBytes,
        duration: nextDuration,
        width: nextWidth,
        height: nextHeight,
        nativeUri: entry.uri,
        source: nextSource,
        dateModified: dateModified ?? prev.dateModified,
        mediaStoreId: mediaStoreId ?? prev.mediaStoreId,
        missingFile: nextMissing,
      };

      const isModified =
        prev.title !== candidate.title ||
        prev.fileName !== candidate.fileName ||
        prev.folder !== candidate.folder ||
        prev.mimeType !== candidate.mimeType ||
        prev.format !== candidate.format ||
        prev.sizeBytes !== candidate.sizeBytes ||
        prev.duration !== candidate.duration ||
        prev.width !== candidate.width ||
        prev.height !== candidate.height ||
        prev.nativeUri !== candidate.nativeUri ||
        prev.source !== candidate.source ||
        prev.dateModified !== candidate.dateModified ||
        prev.mediaStoreId !== candidate.mediaStoreId ||
        prev.missingFile !== nextMissing;

      if (isModified) {
        updatedByIndex.set(matchIdx, candidate);
        updated += 1;
      } else {
        unchanged += 1;
      }
      continue;
    }

    createdVideos.push({
      id: makeId('v', entry, i),
      title,
      folder,
      fileName: entry.name,
      mimeType,
      format,
      sizeBytes,
      duration: durationSec,
      width,
      height,
      lastPosition: 0,
      addedAt: now,
      favorite: false,
      playCount: 0,
      subtitleOffset: 0,
      blobStored: false,
      missingFile: false,
      nativeUri: entry.uri,
      source: 'mediastore',
      dateModified,
      mediaStoreId,
    });
    added += 1;
  }

  let removed = 0;
  if (allowRemovals) {
    for (let i = 0; i < existingVideos.length; i += 1) {
      if (matchedExistingIndices.has(i)) continue;
      const v = existingVideos[i];
      if (v.source === 'mediastore' && !v.blobStored && !v.missingFile) {
        updatedByIndex.set(i, { ...v, missingFile: true });
        removed += 1;
      }
    }
  }

  const changed = added > 0 || updated > 0 || removed > 0;
  if (!changed) {
    return { nextItems: existingVideos, added, updated, unchanged, removed, changed: false };
  }

  const mapped = existingVideos.map((v, idx) => updatedByIndex.get(idx) ?? v);
  const nextItems = createdVideos.length > 0 ? [...createdVideos, ...mapped] : mapped;
  return { nextItems, added, updated, unchanged, removed, changed: true };
}
