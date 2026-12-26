import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  advancePlaySession,
  createPlaySession,
  formatPlayCount,
  getOftenPlayedTracks,
  getQualifyingPlayThreshold,
  markSessionSeek,
} from './playCount';
import {
  buildArtworkPaletteFromPixels,
  DEFAULT_BURGUNDY_PALETTE,
} from './artworkPalette';
import type { AudioTrack } from '../types/media';

function makeSolidBands(
  width: number,
  height: number,
  top: [number, number, number],
  mid: [number, number, number],
  bot: [number, number, number]
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const color = y < height / 3 ? top : y < (height * 2) / 3 ? mid : bot;
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      buf[idx] = color[0];
      buf[idx + 1] = color[1];
      buf[idx + 2] = color[2];
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

function makeTrack(id: string, playCount: number, lastPlayedAt = 0): AudioTrack {
  return {
    id,
    title: id,
    artist: 'Artist',
    album: 'Album',
    genre: 'Genre',
    duration: 180,
    folder: 'Music',
    fileName: `${id}.mp3`,
    mimeType: 'audio/mpeg',
    format: 'MP3',
    sizeBytes: 1000,
    favorite: false,
    playCount,
    addedAt: 1,
    lastPlayedAt,
  };
}

describe('play count tracker', () => {
  it('computes 30s threshold for >=60s tracks and 50% for shorter tracks', () => {
    assert.equal(getQualifyingPlayThreshold(180), 30);
    assert.equal(getQualifyingPlayThreshold(60), 30);
    assert.equal(getQualifyingPlayThreshold(40), 20);
    assert.equal(getQualifyingPlayThreshold(4), 2);
    assert.equal(getQualifyingPlayThreshold(0), 30);
  });

  it('increments exactly once after 30s and ignores pause, resume, and seeking', () => {
    let s = createPlaySession('t1', 0);

    // Seeking straight to 50s must NOT qualify as a play
    const seekStep = advancePlaySession(s, 't1', 50, 180, true);
    assert.equal(seekStep.shouldIncrement, false);
    assert.equal(seekStep.nextState.accumulatedSeconds, 0);

    s = markSessionSeek(seekStep.nextState, 0);
    let increments = 0;

    // Simulate 35 ticks of 1 second each (with a pause in the middle)
    for (let t = 1; t <= 35; t += 1) {
      if (t === 15) {
        const paused = advancePlaySession(s, 't1', t, 180, false);
        assert.equal(paused.shouldIncrement, false);
        s = paused.nextState;
        continue;
      }
      const res = advancePlaySession(s, 't1', t, 180, true);
      if (res.shouldIncrement) increments += 1;
      s = res.nextState;
    }
    assert.equal(increments, 1);

    // Seeking back and continuing must NOT double count in the same session
    s = markSessionSeek(s, 5);
    const replay = advancePlaySession(s, 't1', 6, 180, true);
    assert.equal(replay.shouldIncrement, false);
  });

  it('counts short tracks (<60s) at 50% duration', () => {
    let s = createPlaySession('short', 0);
    let countedAt = -1;
    for (let t = 1; t <= 10; t += 1) {
      const res = advancePlaySession(s, 'short', t, 10, true);
      if (res.shouldIncrement) countedAt = t;
      s = res.nextState;
    }
    assert.equal(countedAt, 5);
  });

  it('ranks Often Played descending with lastPlayedAt tie-break and excludes unplayed', () => {
    const ranked = getOftenPlayedTracks([
      makeTrack('a', 0, 999),
      makeTrack('b', 3, 100),
      makeTrack('c', 7, 50),
      makeTrack('d', 3, 250),
    ]);
    assert.deepEqual(
      ranked.map((t) => t.id),
      ['c', 'd', 'b']
    );
    assert.equal(formatPlayCount(1), '1 play');
    assert.equal(formatPlayCount(5), '5 plays');
  });
});

describe('artwork multi-color palette generator', () => {
  it('returns deep burgundy fallback for missing/invalid pixels', () => {
    const pal = buildArtworkPaletteFromPixels(new Uint8ClampedArray(0), 0, 0);
    assert.equal(pal.isFallback, true);
    assert.equal(pal.gradientCss, DEFAULT_BURGUNDY_PALETTE.gradientCss);
  });

  it('preserves pink-top to black-bottom spatial color relationship', () => {
    const pixels = makeSolidBands(6, 6, [235, 70, 145], [140, 30, 80], [8, 8, 10]);
    const pal = buildArtworkPaletteFromPixels(pixels, 6, 6);
    assert.equal(pal.isFallback, false);
    const topR = Number.parseInt(pal.topColor.slice(1, 3), 16);
    const topB = Number.parseInt(pal.topColor.slice(5, 7), 16);
    const botR = Number.parseInt(pal.bottomColor.slice(1, 3), 16);
    // Top stays pinkish (red & blue strongly exceed dark bottom)
    assert.ok(topR > botR + 60);
    assert.ok(topB > 40);
    assert.ok(botR < 35);
    assert.ok(pal.gradientCss.includes('linear-gradient(180deg'));
  });

  it('blends red-top and blue-bottom artwork naturally and raises overlay on bright covers', () => {
    const redBlue = makeSolidBands(6, 6, [210, 40, 40], [120, 40, 140], [35, 75, 220]);
    const rbPal = buildArtworkPaletteFromPixels(redBlue, 6, 6);
    const rbTopR = Number.parseInt(rbPal.topColor.slice(1, 3), 16);
    const rbTopB = Number.parseInt(rbPal.topColor.slice(5, 7), 16);
    const rbBotB = Number.parseInt(rbPal.lowerMidColor.slice(5, 7), 16);
    assert.ok(rbTopR > rbTopB);
    assert.ok(rbBotB > 50);

    const brightWhite = makeSolidBands(6, 6, [245, 245, 245], [240, 240, 240], [235, 235, 235]);
    const brightPal = buildArtworkPaletteFromPixels(brightWhite, 6, 6);
    assert.ok(brightPal.overlayOpacity >= 0.3);
  });
});
