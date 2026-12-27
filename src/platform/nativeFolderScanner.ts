import { Capacitor, registerPlugin } from '@capacitor/core';

interface NativeScannedFile {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
  folder: string;
}

interface NativeScanResult {
  cancelled: boolean;
  folderName?: string;
  files: NativeScannedFile[];
}

interface NativeChunkResult {
  data: string;
  bytesRead: number;
}

interface NativeFolderScannerPlugin {
  scanFolder(): Promise<NativeScanResult>;
  scanMediaStore(): Promise<NativeScanResult>;
  chooseFolder(): Promise<NativeScanResult>;
  readFileChunk(options: {
    uri: string;
    offset: number;
    length: number;
  }): Promise<NativeChunkResult>;
}

const NativeFolderScanner = registerPlugin<NativeFolderScannerPlugin>('NativeFolderScanner');

const CHUNK_SIZE = 256 * 1024;

function decodeBase64(value: string): ArrayBuffer {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

/**
 * Uses Android MediaStore to scan indexed shared internal audio and video.
 * Files are transferred to the existing IndexedDB ingestion pipeline in small chunks.
 */
export async function scanNativeFolder(): Promise<Array<{ file: File; folder: string; nativeUri: string }> | null> {
  if (!Capacitor.isNativePlatform()) return null;

  const result = await NativeFolderScanner.scanMediaStore();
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
    scanned.push({ file, folder: item.folder || result.folderName || 'Local Folder', nativeUri: item.uri });
  }

  return scanned;
}

