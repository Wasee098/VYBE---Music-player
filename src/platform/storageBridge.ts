/**
 * Platform-abstracted local storage bridge backed by IndexedDB in the browser.
 * Keeping file I/O and media persistence behind this module lets a future Android
 * wrapper (Capacitor / WebView bridge / MediaStore) swap in native storage APIs
 * without changing UI components.
 */

const DB_NAME = 'vybe_offline_media_v1';
const DB_VERSION = 1;

const STORE_BLOBS = 'media_blobs';
const STORE_META = 'app_meta';

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      cachedDbPromise = null;
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS);
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error);
    };
    req.onblocked = () => {
      cachedDbPromise = null;
      reject(new Error('IndexedDB open blocked'));
    };
  });
  return cachedDbPromise;
}

export async function saveMediaBlob(id: string, blob: Blob): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readwrite');
      tx.objectStore(STORE_BLOBS).put(blob, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Graceful no-op in constrained/incognito environments
  }
}

export async function getMediaBlob(id: string): Promise<Blob | null> {
  try {
    const db = await openDB();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_BLOBS).get(id);
      req.onsuccess = () => resolve((req.result as Blob) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteMediaBlob(id: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readwrite');
      tx.objectStore(STORE_BLOBS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function listMediaBlobIds(): Promise<Set<string>> {
  try {
    const db = await openDB();
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_BLOBS).getAllKeys();
      req.onsuccess = () => resolve(req.result ?? []);
      req.onerror = () => reject(req.error);
    });
    return new Set(keys.map((k) => String(k)));
  } catch {
    return new Set();
  }
}

export async function saveMeta<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

const pendingMetaValues = new Map<string, unknown>();
let pendingMetaTimer: number | null = null;

/**
 * Coalesces rapid metadata writes (volume drags, position ticks, bulk toggles)
 * into a single IndexedDB readwrite transaction to reduce disk/CPU churn.
 */
export function scheduleMetaSave<T>(key: string, value: T, delayMs = 350): void {
  pendingMetaValues.set(key, value);
  if (typeof window === 'undefined') {
    void flushPendingMetaSaves();
    return;
  }
  if (pendingMetaTimer !== null) {
    window.clearTimeout(pendingMetaTimer);
  }
  pendingMetaTimer = window.setTimeout(() => {
    pendingMetaTimer = null;
    void flushPendingMetaSaves();
  }, delayMs);
}

export async function flushPendingMetaSaves(): Promise<void> {
  if (pendingMetaTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(pendingMetaTimer);
    pendingMetaTimer = null;
  }
  if (pendingMetaValues.size === 0) return;
  const batch = Array.from(pendingMetaValues.entries());
  pendingMetaValues.clear();
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      const store = tx.objectStore(STORE_META);
      for (const [key, val] of batch) {
        store.put(val, key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

if (typeof window !== 'undefined') {
  const onFlush = () => {
    void flushPendingMetaSaves();
  };
  window.addEventListener('pagehide', onFlush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') onFlush();
  });
}

export async function getMeta<T>(key: string): Promise<T | null> {
  try {
    const db = await openDB();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function clearAllStorage(): Promise<void> {
  pendingMetaValues.clear();
  if (pendingMetaTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(pendingMetaTimer);
    pendingMetaTimer = null;
  }
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_BLOBS, STORE_META], 'readwrite');
      tx.objectStore(STORE_BLOBS).clear();
      tx.objectStore(STORE_META).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export interface ScannedFile {
  file: File;
  folder: string;
  /** Android SAF URI retained for Media3 playback outside the WebView. */
  nativeUri?: string;
}

const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'webm']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'mkv', 'avi', 'mov', 'webm', 'm4v']);

export function isSupportedAudioFile(file: File): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (file.type.startsWith('audio/')) return true;
  return AUDIO_EXTENSIONS.has(ext) && !file.type.startsWith('video/');
}

export function isSupportedVideoFile(file: File): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (file.type.startsWith('video/')) return true;
  return VIDEO_EXTENSIONS.has(ext);
}

/**
 * Attempts modern File System Access directory picker for automatic local folder scanning.
 * Returns null if unsupported or cancelled so the UI can fall back to webkitdirectory input.
 */
export async function scanFolderWithPicker(): Promise<ScannedFile[] | null> {
  // Android uses the Storage Access Framework and remembers the selected folder permission.
  if (typeof window !== 'undefined') {
    try {
      const { scanNativeSafFolder } = await import('./nativeFolderScanner');
      const nativeFiles = await scanNativeSafFolder();
      if (nativeFiles !== null) return nativeFiles;
    } catch {
      // Fall through to the browser folder picker when the native bridge is unavailable.
    }
  }

  const win = window as Window & {
    showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
  };
  if (typeof win.showDirectoryPicker !== 'function') {
    return null;
  }
  try {
    const dirHandle = await win.showDirectoryPicker();
    const collected: ScannedFile[] = [];

    async function walk(handle: FileSystemDirectoryHandle, path: string): Promise<void> {
      const entries = (handle as unknown as {
        values: () => AsyncIterable<FileSystemHandle>;
      }).values();
      for await (const entry of entries) {
        if (entry.kind === 'file') {
          const file = await (entry as FileSystemFileHandle).getFile();
          if (isSupportedAudioFile(file) || isSupportedVideoFile(file)) {
            collected.push({ file, folder: path });
          }
        } else if (entry.kind === 'directory') {
          await walk(entry as FileSystemDirectoryHandle, path + ' / ' + entry.name);
        }
      }
    }

    await walk(dirHandle, dirHandle.name || 'Local Folder');
    return collected;
  } catch {
    return null;
  }
}

export function readAudioDuration(file: File | Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement(file.type.startsWith('video/') ? 'video' : 'audio');
    el.preload = 'metadata';
    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timeout);
      el.onloadedmetadata = null;
      el.onerror = null;
      el.pause();
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(url);
    };
    const timeout = window.setTimeout(() => {
      cleanup();
      resolve(0);
    }, 3500);
    el.onloadedmetadata = () => {
      const d = Number.isFinite(el.duration) ? el.duration : 0;
      cleanup();
      resolve(d);
    };
    el.onerror = () => {
      cleanup();
      resolve(0);
    };
    el.src = url;
  });
}

export interface VideoMetadataResult {
  duration: number;
  width: number;
  height: number;
  posterUrl?: string;
}

export interface VideoMetadataOptions {
  captureThumbnail?: boolean;
  maxWidth?: number;
  quality?: number;
}

/**
 * Extracts real video duration, resolution, and an optional compact JPEG thumbnail frame
 * via a streaming object URL so large video files are never read into JS memory.
 */
export function readVideoMetadataAndThumbnail(
  file: File | Blob,
  options: VideoMetadataOptions = {}
): Promise<VideoMetadataResult> {
  const { captureThumbnail = true, maxWidth = 320, quality = 0.7 } = options;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let finished = false;
    let duration = 0;
    let width = 0;
    let height = 0;

    const finalize = (posterUrl?: string) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve({ duration, width, height, posterUrl });
    };

    const timeout = window.setTimeout(() => finalize(undefined), 5000);

    const captureFrame = () => {
      try {
        if (!video.videoWidth || !video.videoHeight) {
          finalize(undefined);
          return;
        }
        const targetWidth = Math.min(Math.max(120, maxWidth), video.videoWidth);
        const scale = targetWidth / video.videoWidth;
        const targetHeight = Math.max(1, Math.round(video.videoHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finalize(undefined);
          return;
        }
        ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
        const dataUrl = canvas.toDataURL('image/jpeg', Math.max(0.4, Math.min(0.9, quality)));
        canvas.width = 0;
        canvas.height = 0;
        finalize(dataUrl.startsWith('data:image/jpeg') ? dataUrl : undefined);
      } catch {
        finalize(undefined);
      }
    };

    video.onloadedmetadata = () => {
      duration = Number.isFinite(video.duration) ? video.duration : 0;
      width = video.videoWidth || 0;
      height = video.videoHeight || 0;
      if (!captureThumbnail) {
        finalize(undefined);
        return;
      }
      if (duration > 0.25 && width > 0 && height > 0) {
        const seekTime = Math.min(1.2, duration * 0.15);
        video.onseeked = captureFrame;
        try {
          video.currentTime = seekTime;
        } catch {
          captureFrame();
        }
      } else {
        captureFrame();
      }
    };

    video.onerror = () => finalize(undefined);
    video.src = url;
  });
}

/**
 * Generates a lightweight offline fingerprint from file size + head/tail 64KB slices
 * so renamed copies of the same unmodified audio file are recognized and updated
 * in place instead of creating duplicate library entries.
 */
export async function computeAudioFingerprint(blob: Blob): Promise<string> {
  const SLICE = 64 * 1024;
  const size = blob.size;
  const head = new Uint8Array(await blob.slice(0, Math.min(size, SLICE)).arrayBuffer());
  const tailStart = Math.max(head.length, size - SLICE);
  const tail =
    tailStart < size
      ? new Uint8Array(await blob.slice(tailStart, size).arrayBuffer())
      : new Uint8Array(0);

  const combined = new Uint8Array(8 + head.length + tail.length);
  const view = new DataView(combined.buffer);
  view.setUint32(0, Math.floor(size / 0x100000000));
  view.setUint32(4, size >>> 0);
  combined.set(head, 8);
  combined.set(tail, 8 + head.length);

  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', combined);
      const hex = Array.from(new Uint8Array(digest))
        .slice(0, 12)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `fp-${size}-${hex}`;
    } catch {
      // fall through to FNV-1a
    }
  }

  // Deterministic FNV-1a 64-bit fallback
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < combined.length; i += 1) {
    const b = combined[i];
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ b, 0x85ebca6b) >>> 0;
  }
  return `fp-${size}-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function getPlatformCapabilities() {
  const hasDirectoryPicker =
    typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  const hasMediaSession =
    typeof navigator !== 'undefined' && 'mediaSession' in navigator;
  const hasPiP =
    typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled;
  const hasWebAudio =
    typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window);
  const hasIndexedDB = typeof indexedDB !== 'undefined';

  return {
    runtime: 'Web Offline Engine',
    hasDirectoryPicker,
    hasMediaSession,
    hasPiP,
    hasWebAudio,
    hasIndexedDB,
    nativeAndroidNeeded: [
      'Background foreground service for persistent screen-off playback on all devices',
      'System-wide MediaStore automatic indexing without folder permission prompts',
      'Hardware codec decoding for uncommon MKV/AVI/AC3 video streams',
    ],
  };
}
