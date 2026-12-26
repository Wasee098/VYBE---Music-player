/**
 * Pure TypeScript, zero-dependency offline audio metadata parser.
 * Reads embedded tags & album artwork directly from local ArrayBuffers/Blobs
 * without uploading files to any server or calling external APIs.
 *
 * Supports:
 *  - MP3: ID3v2.2, ID3v2.3, ID3v2.4 (TIT2, TPE1, TALB, TCON, TDRC/TYER, APIC, USLT) + ID3v1 fallback
 *  - FLAC: VORBIS_COMMENT & PICTURE metadata blocks
 *  - MP4 / M4A / AAC: moov -> udta -> meta -> ilst atoms (©nam, ©ART, ©alb, ©gen, ©day, covr)
 */

export interface ParsedAudioMetadata {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  lyrics?: string;
  artworkDataUrl?: string;
}

function readSynchsafeInt(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] +
    (bytes[offset + 1] << 8) +
    (bytes[offset + 2] << 16) +
    ((bytes[offset + 3] << 24) >>> 0)
  );
}

function readUint24BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2];
}

function bytesToLatin1(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end; i += 1) {
    if (bytes[i] === 0) break;
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function decodeText(bytes: Uint8Array, encodingByte: number): string {
  if (bytes.length === 0) return '';
  try {
    if (encodingByte === 1 || encodingByte === 2) {
      // UTF-16 with BOM (1) or UTF-16BE (2)
      let enc: 'utf-16le' | 'utf-16be' = encodingByte === 2 ? 'utf-16be' : 'utf-16le';
      let slice = bytes;
      if (bytes.length >= 2) {
        if (bytes[0] === 0xff && bytes[1] === 0xfe) {
          enc = 'utf-16le';
          slice = bytes.subarray(2);
        } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
          enc = 'utf-16be';
          slice = bytes.subarray(2);
        }
      }
      const decoder = new TextDecoder(enc);
      return decoder.decode(slice).replace(/\0/g, '').trim();
    }
    if (encodingByte === 3) {
      return new TextDecoder('utf-8').decode(bytes).replace(/\0/g, '').trim();
    }
    // ISO-8859-1
    return new TextDecoder('iso-8859-1').decode(bytes).replace(/\0/g, '').trim();
  } catch {
    return bytesToLatin1(bytes, 0, bytes.length).trim();
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const sub = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function parseImageDataUrl(mime: string, data: Uint8Array): string | undefined {
  if (data.length < 4 || data.length > 2_500_000) return undefined;
  let safeMime = mime.toLowerCase().trim();
  if (safeMime === 'jpg' || safeMime === 'image/jpg') safeMime = 'image/jpeg';
  else if (safeMime === 'png') safeMime = 'image/png';
  else if (!safeMime.startsWith('image/')) {
    if (data[0] === 0xff && data[1] === 0xd8) safeMime = 'image/jpeg';
    else if (data[0] === 0x89 && data[1] === 0x50) safeMime = 'image/png';
    else if (data[0] === 0x52 && data[1] === 0x49) safeMime = 'image/webp';
    else safeMime = 'image/jpeg';
  }
  return `data:${safeMime};base64,${uint8ToBase64(data)}`;
}

function cleanGenreString(raw: string): string {
  // Strip ID3v1 numeric genre wrapper like "(17)Rock" -> "Rock"
  const stripped = raw.replace(/^\(\d+\)\s*/, '').trim();
  return stripped || raw.trim();
}

function parseYear(raw: string): number | undefined {
  const match = raw.match(/\b(19\d{2}|20\d{2}|2100)\b/);
  if (!match) return undefined;
  return Number.parseInt(match[1], 10);
}

function findTerminator(bytes: Uint8Array, start: number, encodingByte: number): number {
  if (encodingByte === 1 || encodingByte === 2) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
    }
    return bytes.length;
  }
  const idx = bytes.indexOf(0, start);
  return idx === -1 ? bytes.length : idx;
}

function unsynchronize(bytes: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    out.push(bytes[i]);
    if (bytes[i] === 0xff && i + 1 < bytes.length && bytes[i + 1] === 0x00) {
      i += 1;
    }
  }
  return new Uint8Array(out);
}

export function parseID3v2Buffer(bytes: Uint8Array): ParsedAudioMetadata {
  const meta: ParsedAudioMetadata = {};
  if (bytes.length < 10) return meta;
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return meta; // "ID3"

  const version = bytes[3]; // 2, 3, or 4
  const flags = bytes[5];
  const tagUnsync = (flags & 0x80) !== 0;
  const tagSize = readSynchsafeInt(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);

  let offset = 10;
  // Skip extended header if present
  if ((flags & 0x40) !== 0 && offset + 4 <= tagEnd) {
    const extSize =
      version === 4 ? readSynchsafeInt(bytes, offset) : readUint32BE(bytes, offset);
    offset += version === 4 ? extSize : 4 + extSize;
  }

  while (offset < tagEnd) {
    let frameId = '';
    let frameSize = 0;
    let frameHeaderSize = 10;
    let frameFlags2 = 0;

    if (version === 2) {
      if (offset + 6 > tagEnd) break;
      frameId = bytesToLatin1(bytes, offset, offset + 3);
      if (!/^[A-Z0-9]{3}$/.test(frameId)) break;
      frameSize = readUint24BE(bytes, offset + 3);
      frameHeaderSize = 6;
    } else {
      if (offset + 10 > tagEnd) break;
      frameId = bytesToLatin1(bytes, offset, offset + 4);
      if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
      frameSize =
        version === 4
          ? readSynchsafeInt(bytes, offset + 4)
          : readUint32BE(bytes, offset + 4);
      frameFlags2 = bytes[offset + 9];
      frameHeaderSize = 10;
    }

    if (frameSize <= 0 || offset + frameHeaderSize + frameSize > tagEnd) break;

    let data = bytes.subarray(offset + frameHeaderSize, offset + frameHeaderSize + frameSize);
    offset += frameHeaderSize + frameSize;

    // Handle unsynchronization if set
    const frameUnsync = version === 4 && (frameFlags2 & 0x02) !== 0;
    if (tagUnsync || frameUnsync) {
      data = unsynchronize(data);
    }

    if (data.length === 0) continue;

    if (frameId === 'TIT2' || frameId === 'TT2') {
      const val = decodeText(data.subarray(1), data[0]);
      if (val) meta.title = val;
    } else if (frameId === 'TPE1' || frameId === 'TP1') {
      const val = decodeText(data.subarray(1), data[0]);
      if (val) meta.artist = val;
    } else if (frameId === 'TALB' || frameId === 'TAL') {
      const val = decodeText(data.subarray(1), data[0]);
      if (val) meta.album = val;
    } else if (frameId === 'TCON' || frameId === 'TCO') {
      const val = decodeText(data.subarray(1), data[0]);
      if (val) meta.genre = cleanGenreString(val);
    } else if (frameId === 'TDRC' || frameId === 'TYER' || frameId === 'TYE') {
      const val = decodeText(data.subarray(1), data[0]);
      const yr = parseYear(val);
      if (yr) meta.year = yr;
    } else if (frameId === 'USLT' || frameId === 'ULT') {
      if (data.length > 5) {
        const enc = data[0];
        const descEnd = findTerminator(data, 4, enc);
        const textStart = enc === 1 || enc === 2 ? descEnd + 2 : descEnd + 1;
        if (textStart < data.length) {
          const val = decodeText(data.subarray(textStart), enc);
          if (val) meta.lyrics = val;
        }
      }
    } else if (frameId === 'APIC' || frameId === 'PIC') {
      if (meta.artworkDataUrl) continue;
      const enc = data[0];
      let mime = 'image/jpeg';
      let cursor = 1;
      if (frameId === 'PIC') {
        mime = bytesToLatin1(data, 1, 4).toLowerCase();
        cursor = 4;
      } else {
        const mimeEnd = data.indexOf(0, 1);
        if (mimeEnd === -1) continue;
        mime = bytesToLatin1(data, 1, mimeEnd);
        cursor = mimeEnd + 1;
      }
      if (cursor >= data.length) continue;
      cursor += 1; // picture type byte
      const descEnd = findTerminator(data, cursor, enc);
      const imgStart = enc === 1 || enc === 2 ? descEnd + 2 : descEnd + 1;
      if (imgStart < data.length) {
        const url = parseImageDataUrl(mime, data.subarray(imgStart));
        if (url) meta.artworkDataUrl = url;
      }
    }
  }

  return meta;
}

export function parseID3v1Buffer(tail: Uint8Array): ParsedAudioMetadata {
  const meta: ParsedAudioMetadata = {};
  if (tail.length < 128) return meta;
  const start = tail.length - 128;
  if (tail[start] !== 0x54 || tail[start + 1] !== 0x41 || tail[start + 2] !== 0x47) {
    return meta; // "TAG"
  }
  const title = bytesToLatin1(tail, start + 3, start + 33).trim();
  const artist = bytesToLatin1(tail, start + 33, start + 63).trim();
  const album = bytesToLatin1(tail, start + 63, start + 93).trim();
  const yearStr = bytesToLatin1(tail, start + 93, start + 97).trim();
  if (title) meta.title = title;
  if (artist) meta.artist = artist;
  if (album) meta.album = album;
  const yr = parseYear(yearStr);
  if (yr) meta.year = yr;
  return meta;
}

export function parseFlacMetadataBuffer(bytes: Uint8Array): ParsedAudioMetadata {
  const meta: ParsedAudioMetadata = {};
  if (bytes.length < 8) return meta;
  if (
    bytes[0] !== 0x66 || // f
    bytes[1] !== 0x4c || // L
    bytes[2] !== 0x61 || // a
    bytes[3] !== 0x43 // C
  ) {
    return meta;
  }

  let offset = 4;
  let isLast = false;
  while (!isLast && offset + 4 <= bytes.length) {
    const header = bytes[offset];
    isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = readUint24BE(bytes, offset + 1);
    offset += 4;
    if (offset + blockLen > bytes.length) break;

    const block = bytes.subarray(offset, offset + blockLen);
    offset += blockLen;

    if (blockType === 4) {
      // VORBIS_COMMENT (little-endian lengths)
      let c = 0;
      if (block.length < 8) continue;
      const vendorLen = readUint32LE(block, c);
      c += 4 + vendorLen;
      if (c + 4 > block.length) continue;
      const count = readUint32LE(block, c);
      c += 4;
      const decoder = new TextDecoder('utf-8');
      for (let i = 0; i < count && c + 4 <= block.length; i += 1) {
        const len = readUint32LE(block, c);
        c += 4;
        if (c + len > block.length) break;
        const entry = decoder.decode(block.subarray(c, c + len));
        c += len;
        const eq = entry.indexOf('=');
        if (eq === -1) continue;
        const key = entry.slice(0, eq).toUpperCase();
        const val = entry.slice(eq + 1).trim();
        if (!val) continue;
        if (key === 'TITLE' && !meta.title) meta.title = val;
        else if (key === 'ARTIST' && !meta.artist) meta.artist = val;
        else if (key === 'ALBUM' && !meta.album) meta.album = val;
        else if (key === 'GENRE' && !meta.genre) meta.genre = val;
        else if ((key === 'DATE' || key === 'YEAR') && !meta.year) meta.year = parseYear(val);
        else if (key === 'LYRICS' && !meta.lyrics) meta.lyrics = val;
      }
    } else if (blockType === 6 && !meta.artworkDataUrl) {
      // PICTURE (big-endian lengths)
      if (block.length < 32) continue;
      let c = 4; // skip picture type
      const mimeLen = readUint32BE(block, c);
      c += 4;
      if (c + mimeLen > block.length) continue;
      const mime = bytesToLatin1(block, c, c + mimeLen);
      c += mimeLen;
      if (c + 4 > block.length) continue;
      const descLen = readUint32BE(block, c);
      c += 4 + descLen + 16; // skip width/height/depth/colors
      if (c + 4 > block.length) continue;
      const dataLen = readUint32BE(block, c);
      c += 4;
      if (c + dataLen <= block.length) {
        const url = parseImageDataUrl(mime, block.subarray(c, c + dataLen));
        if (url) meta.artworkDataUrl = url;
      }
    }
  }

  return meta;
}

function readAtomName(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3]
  );
}

function parseMp4Ilst(bytes: Uint8Array, start: number, end: number, meta: ParsedAudioMetadata): void {
  let offset = start;
  const decoder = new TextDecoder('utf-8');
  while (offset + 8 <= end) {
    const size = readUint32BE(bytes, offset);
    if (size < 8 || offset + size > end) break;
    const type = readAtomName(bytes, offset + 4);
    let inner = offset + 8;
    const atomEnd = offset + size;

    while (inner + 8 <= atomEnd) {
      const subSize = readUint32BE(bytes, inner);
      if (subSize < 8 || inner + subSize > atomEnd) break;
      const subType = readAtomName(bytes, inner + 4);
      if (subType === 'data' && subSize > 16) {
        const dataFlag = readUint32BE(bytes, inner + 8) & 0x00ffffff;
        const payload = bytes.subarray(inner + 16, inner + subSize);
        if (type === '\u00A9nam' && !meta.title) meta.title = decoder.decode(payload).trim();
        else if (type === '\u00A9ART' && !meta.artist) meta.artist = decoder.decode(payload).trim();
        else if (type === '\u00A9alb' && !meta.album) meta.album = decoder.decode(payload).trim();
        else if (type === '\u00A9gen' && !meta.genre) meta.genre = decoder.decode(payload).trim();
        else if (type === '\u00A9day' && !meta.year) meta.year = parseYear(decoder.decode(payload));
        else if (type === 'covr' && !meta.artworkDataUrl) {
          const mime = dataFlag === 14 ? 'image/png' : 'image/jpeg';
          const url = parseImageDataUrl(mime, payload);
          if (url) meta.artworkDataUrl = url;
        }
      }
      inner += subSize;
    }

    offset += size;
  }
}

function walkMp4Atoms(bytes: Uint8Array, start: number, end: number, meta: ParsedAudioMetadata): void {
  let offset = start;
  while (offset + 8 <= end) {
    const size = readUint32BE(bytes, offset);
    if (size < 8 || offset + size > end) break;
    const type = readAtomName(bytes, offset + 4);
    if (type === 'moov' || type === 'udta') {
      walkMp4Atoms(bytes, offset + 8, offset + size, meta);
    } else if (type === 'meta') {
      walkMp4Atoms(bytes, offset + 12, offset + size, meta); // skip version+flags
    } else if (type === 'ilst') {
      parseMp4Ilst(bytes, offset + 8, offset + size, meta);
    }
    offset += size;
  }
}

export async function extractAudioMetadata(file: File | Blob, fileName = ''): Promise<ParsedAudioMetadata> {
  try {
    const headSize = Math.min(file.size, 2 * 1024 * 1024); // inspect up to 2MB header (covers artwork)
    const headBuf = await file.slice(0, headSize).arrayBuffer();
    const head = new Uint8Array(headBuf);
    const ext = fileName.split('.').pop()?.toLowerCase() ?? '';

    let meta: ParsedAudioMetadata = {};

    if (head.length >= 10 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
      meta = parseID3v2Buffer(head);
    } else if (head.length >= 4 && head[0] === 0x66 && head[1] === 0x4c && head[2] === 0x61 && head[3] === 0x43) {
      meta = parseFlacMetadataBuffer(head);
    } else if (
      ['m4a', 'mp4', 'aac'].includes(ext) ||
      (head.length >= 8 && readAtomName(head, 4) === 'ftyp')
    ) {
      walkMp4Atoms(head, 0, head.length, meta);
    }

    // ID3v1 fallback for MP3 if key tags missing
    if ((!meta.title || !meta.artist) && file.size >= 128 && (ext === 'mp3' || file.type.includes('mpeg'))) {
      const tailBuf = await file.slice(file.size - 128, file.size).arrayBuffer();
      const v1 = parseID3v1Buffer(new Uint8Array(tailBuf));
      meta = {
        ...v1,
        ...meta,
      };
    }

    return meta;
  } catch {
    return {};
  }
}
