import { Capacitor, registerPlugin } from '@capacitor/core';
import type { MediaStoreEntry } from '../utils/mediaIndexDiff';

interface NativeScannedFile {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
  folder: string;
}

interface NativeSafScanResult {
  cancelled: boolean;
  folderName?: string;
  files: NativeScannedFile[];
}

interface NativeMediaStoreResult {
  cancelled: boolean;
  permissionDenied?: boolean;
  audioGranted?: boolean;
  videoGranted?: boolean;
  files: MediaStoreEntry[];
}

interface NativeChunkResult {
  data: string;
  bytesRead: number;
}

interface NativeFolderScannerPlugin {
  scanFolder(): Promise<NativeSafScanResult>;
  scanMediaStore(): Promise<NativeMediaStoreResult>;
  chooseFolder(): Promise<NativeSafScanResult>;
  readFileChunk(options: {
    uri: string;
    offset: number;
    length: number;
  }): Promise<NativeChunkResult>;
}

const NativeFolderScanner = registerPlugin<NativeFolderScannerPlugin>('NativeFolderScanner');

const CHUNK_SIZE = 256 * 1024;

export interface MediaStoreScanResult {
  cancelled: boolean;
  permissionDenied: boolean;
  audioGranted: boolean;
  videoGranted: boolean;
  files: MediaStoreEntry[];
}

function decodeBase64(value: string): ArrayBuffer {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

export function isNativeAndroidPlatform(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

/**
 * Converts a native Android content:// URI into a WebView-safe URL where supported.
 * Returns null on web or if conversion fails.
 */
export function convertNativeMediaUri(uri: string): string | null {
  if (!uri || !isNativeAndroidPlatform()) return null;
  try {
    return Capacitor.convertFileSrc(uri);
  } catch {
    return null;
  }
}

/**
 * Lightweight Android MediaStore metadata scan.
 * Transfers metadata entries only — never copies file bytes or Base64 chunks into JS.
 * Returns null when running outside native Android.
 */
export async function scanMediaStoreIndex(): Promise<MediaStoreScanResult | null> {
  if (!isNativeAndroidPlatform()) return null;

  const result = await NativeFolderScanner.scanMediaStore();
  if (result.cancelled) {
    return {
      cancelled: true,
      permissionDenied: false,
      audioGranted: false,
      videoGranted: false,
      files: [],
    };
  }

  const permissionDenied = Boolean(result.permissionDenied);
  return {
    cancelled: false,
    permissionDenied,
    audioGranted: result.audioGranted ?? !permissionDenied,
    videoGranted: result.videoGranted ?? !permissionDenied,
    files: Array.isArray(result.files) ? result.files : [],
  };
}

/**
 * Preserved manual SAF folder picker import.
 * Uses NativeFolderScanner.scanFolder() so the user can explicitly pick and import a folder.
 * Returns null on web so browser directory picker / input fallback runs.
 */
export async function scanNativeSafFolder(): Promise<
  Array<{ file: File; folder: string; nativeUri: string }> | null
> {
  if (!isNativeAndroidPlatform()) return null;

  const result = await NativeFolderScanner.scanFolder();
  if (result.cancelled) return [];

  const scanned: Array<{ file: File; folder: string; nativeUri: string }> = [];

  for (const item of result.files) {
    const chunks: BlobPart[] = [];
    let offset = 0;
    const expectedSize = Math.max(0, item.size);

    while (expectedSize === 0 || offset < expectedSize) {
      const length = expectedSize === 0 ? CHUNK_SIZE : Math.min(CHUNK_SIZE, expectedSize - offset);
      const chunk = await NativeFolderScanner.readFileChunk({
        uri: item.uri,
        offset,
        length,
      });

      if (chunk.bytesRead <= 0) break;
      chunks.push(decodeBase64(chunk.data));
      offset += chunk.bytesRead;
    }

    if (expectedSize > 0 && offset === 0) continue;

    const blob = new Blob(chunks, { type: item.mimeType || 'application/octet-stream' });
    const file = new File([blob], item.name, {
      type: item.mimeType || 'application/octet-stream',
      lastModified: Date.now(),
    });
    scanned.push({
      file,
      folder: item.folder || result.folderName || 'Local Folder',
      nativeUri: item.uri,
    });
  }

  return scanned;
}

/**
 * Backwards-compatible alias pointing to the manual SAF folder picker.
 */
export const scanNativeFolder = scanNativeSafFolder;
