import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWindowedNativeQueue,
  MAX_EMBEDDED_ARTWORK_BASE64_LEN,
  resolveNativeArtworkPayload,
  shouldUseWebMediaSession,
} from './nativeQueue';
import { advancePlaySession, createPlaySession } from './playCount';

test('buildWindowedNativeQueue returns full queue when within limit', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ id: `t-${i}` }));
  const res = buildWindowedNativeQueue(items, 't-7', 50);
  assert.equal(res.items.length, 10);
  assert.strictEqual(res.items, items);
  assert.equal(res.startIndex, 7);
});

test('buildWindowedNativeQueue centers bounded window around target and preserves order', () => {
  const items = Array.from({ length: 1000 }, (_, i) => ({ id: `t-${i}` }));

  // Middle target
  const mid = buildWindowedNativeQueue(items, 't-500', 100);
  assert.equal(mid.items.length, 100);
  assert.equal(mid.items[mid.startIndex].id, 't-500');
  assert.equal(mid.items[0].id, 't-450');
  assert.equal(mid.items[99].id, 't-549');

  // Near start
  const start = buildWindowedNativeQueue(items, 't-2', 100);
  assert.equal(start.items.length, 100);
  assert.equal(start.items[0].id, 't-0');
  assert.equal(start.items[start.startIndex].id, 't-2');

  // Near end
  const end = buildWindowedNativeQueue(items, 't-998', 100);
  assert.equal(end.items.length, 100);
  assert.equal(end.items[99].id, 't-999');
  assert.equal(end.items[end.startIndex].id, 't-998');

  // Missing target
  const missing = buildWindowedNativeQueue(items, 'nope', 100);
  assert.equal(missing.items.length, 0);
  assert.equal(missing.startIndex, -1);
});

test('resolveNativeArtworkPayload prefers nativeArtworkUri and caps active embedded base64 artwork', () => {
  const both = resolveNativeArtworkPayload(
    {
      nativeArtworkUri: 'content://media/external/audio/albumart/99',
      artworkUrl: 'data:image/jpeg;base64,AAAA',
    },
    true
  );
  assert.equal(both.artworkUri, 'content://media/external/audio/albumart/99');
  assert.equal(both.artworkDataBase64, undefined);

  // Embedded artwork forwarded only for active track
  const activeEmbedded = resolveNativeArtworkPayload(
    { artworkUrl: 'data:image/png;base64,iVBORw0KGgo=' },
    true
  );
  assert.equal(activeEmbedded.artworkDataBase64, 'iVBORw0KGgo=');

  const inactiveEmbedded = resolveNativeArtworkPayload(
    { artworkUrl: 'data:image/png;base64,iVBORw0KGgo=' },
    false
  );
  assert.equal(inactiveEmbedded.artworkDataBase64, undefined);

  // Oversized base64 rejected safely
  const huge = 'A'.repeat(MAX_EMBEDDED_ARTWORK_BASE64_LEN + 1);
  const rejected = resolveNativeArtworkPayload(
    { artworkUrl: `data:image/jpeg;base64,${huge}` },
    true
  );
  assert.equal(rejected.artworkDataBase64, undefined);
});

test('shouldUseWebMediaSession disables Web session when native playback is active', () => {
  assert.equal(shouldUseWebMediaSession(false, false), true);
  assert.equal(shouldUseWebMediaSession(false, true), true);
  assert.equal(shouldUseWebMediaSession(true, false), true);
  assert.equal(shouldUseWebMediaSession(true, true), false);
});

test('native 500ms polling simulation increments qualifying play count exactly once', () => {
  let session = createPlaySession('ms-a-1', 0);
  let increments = 0;

  // Simulate 65 ticks of 0.5s (32.5s total) while playing
  for (let i = 1; i <= 65; i += 1) {
    const pos = i * 0.5;
    const step = advancePlaySession(session, 'ms-a-1', pos, 180, true);
    session = step.nextState;
    if (step.shouldIncrement) increments += 1;
  }
  assert.equal(increments, 1);

  // Pausing and continuing must not increment again
  const paused = advancePlaySession(session, 'ms-a-1', 35, 180, false);
  assert.equal(paused.shouldIncrement, false);
  const resumed = advancePlaySession(paused.nextState, 'ms-a-1', 35.5, 180, true);
  assert.equal(resumed.shouldIncrement, false);
});
