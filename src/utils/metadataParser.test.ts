import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseFlacMetadataBuffer,
  parseID3v1Buffer,
  parseID3v2Buffer,
} from './metadataParser';

function makeSynchsafe(n: number): number[] {
  return [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
}

function makeUint32BE(n: number): number[] {
  return [(n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function makeUint32LE(n: number): number[] {
  return [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];
}

function makeTextFrame(id: string, text: string): number[] {
  const payload = [0x03, ...new TextEncoder().encode(text)]; // UTF-8
  return [
    ...new TextEncoder().encode(id),
    ...makeUint32BE(payload.length),
    0x00,
    0x00,
    ...payload,
  ];
}

function makeApicFrame(mime: string, imgBytes: number[]): number[] {
  const payload = [
    0x00, // ISO-8859-1
    ...new TextEncoder().encode(mime),
    0x00,
    0x03, // front cover
    0x00, // empty description
    ...imgBytes,
  ];
  return [
    ...new TextEncoder().encode('APIC'),
    ...makeUint32BE(payload.length),
    0x00,
    0x00,
    ...payload,
  ];
}

test('parseID3v2Buffer extracts title, artist, album, genre, year, and embedded artwork', () => {
  const fakeJpeg = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46];
  const frames = [
    ...makeTextFrame('TIT2', 'Signal in Rain'),
    ...makeTextFrame('TPE1', 'Maya Chen'),
    ...makeTextFrame('TALB', 'City Lights'),
    ...makeTextFrame('TCON', '(17)Electronic'),
    ...makeTextFrame('TYER', '2026'),
    ...makeApicFrame('image/jpeg', fakeJpeg),
  ];
  const tag = new Uint8Array([
    0x49, 0x44, 0x33, // ID3
    0x03, 0x00, 0x00, // v2.3
    ...makeSynchsafe(frames.length),
    ...frames,
  ]);

  const parsed = parseID3v2Buffer(tag);
  assert.equal(parsed.title, 'Signal in Rain');
  assert.equal(parsed.artist, 'Maya Chen');
  assert.equal(parsed.album, 'City Lights');
  assert.equal(parsed.genre, 'Electronic');
  assert.equal(parsed.year, 2026);
  assert.ok(parsed.artworkDataUrl?.startsWith('data:image/jpeg;base64,'));
});

test('parseID3v1Buffer reads trailing TAG fields', () => {
  const buf = new Uint8Array(128);
  const enc = new TextEncoder();
  buf.set(enc.encode('TAG'), 0);
  buf.set(enc.encode('Old Tape'), 3);
  buf.set(enc.encode('Studio Band'), 33);
  buf.set(enc.encode('Analog Sessions'), 63);
  buf.set(enc.encode('1998'), 93);

  const parsed = parseID3v1Buffer(buf);
  assert.equal(parsed.title, 'Old Tape');
  assert.equal(parsed.artist, 'Studio Band');
  assert.equal(parsed.album, 'Analog Sessions');
  assert.equal(parsed.year, 1998);
});

test('parseFlacMetadataBuffer extracts Vorbis comments', () => {
  const enc = new TextEncoder();
  const vendor = enc.encode('vybe');
  const comments = ['TITLE=Lossless Horizon', 'ARTIST=Kuro', 'ALBUM=Waves', 'DATE=2025'];
  const commentBytes: number[] = [];
  for (const c of comments) {
    const raw = enc.encode(c);
    commentBytes.push(...makeUint32LE(raw.length), ...raw);
  }
  const block = [
    ...makeUint32LE(vendor.length),
    ...vendor,
    ...makeUint32LE(comments.length),
    ...commentBytes,
  ];
  const flac = new Uint8Array([
    0x66, 0x4c, 0x61, 0x43, // fLaC
    0x84, // isLast=1, type=4 (VORBIS_COMMENT)
    (block.length >> 16) & 0xff,
    (block.length >> 8) & 0xff,
    block.length & 0xff,
    ...block,
  ]);

  const parsed = parseFlacMetadataBuffer(flac);
  assert.equal(parsed.title, 'Lossless Horizon');
  assert.equal(parsed.artist, 'Kuro');
  assert.equal(parsed.album, 'Waves');
  assert.equal(parsed.year, 2025);
});
