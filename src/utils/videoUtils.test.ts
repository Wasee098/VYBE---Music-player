import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findActiveSubtitleWithOffset,
  findExistingVideoMatch,
  formatResolution,
  getContinueWatchingVideos,
  getNextVideoIndex,
  getPreviousVideoIndex,
  getRecentlyPlayedVideos,
  getResumeProgressPercent,
  reorderIds,
  searchAndSortVideos,
  VIDEO_SPEEDS,
} from './videoUtils';
import { parseSubtitles } from './audioMath';
import type { VideoItem } from '../types/media';

const sampleVideos: VideoItem[] = [
  {
    id: 'v1',
    title: 'Sunset Drive',
    folder: 'Trips',
    fileName: 'Sunset Drive.mp4',
    mimeType: 'video/mp4',
    format: 'MP4',
    sizeBytes: 50_000_000,
    duration: 120,
    width: 1920,
    height: 1080,
    lastPosition: 45,
    addedAt: 100,
    lastPlayedAt: 500,
    favorite: true,
  },
  {
    id: 'v2',
    title: 'City Timelapse',
    folder: 'Clips',
    fileName: 'City Timelapse.webm',
    mimeType: 'video/webm',
    format: 'WEBM',
    sizeBytes: 12_000_000,
    duration: 60,
    width: 1280,
    height: 720,
    lastPosition: 0,
    addedAt: 300,
    lastPlayedAt: 200,
    favorite: false,
  },
  {
    id: 'v3',
    title: 'Finished Clip',
    folder: 'Trips',
    fileName: 'Finished Clip.mov',
    mimeType: 'video/quicktime',
    format: 'MOV',
    sizeBytes: 25_000_000,
    duration: 30,
    width: 640,
    height: 360,
    lastPosition: 29.5,
    addedAt: 200,
    lastPlayedAt: 400,
  },
];

test('VIDEO_SPEEDS contains all requested playback speeds', () => {
  assert.deepEqual([...VIDEO_SPEEDS], [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]);
});

test('formatResolution and resume progress compute accurately', () => {
  assert.equal(formatResolution(1920, 1080), '1920×1080');
  assert.equal(formatResolution(0, 720), '');
  assert.equal(Math.round(getResumeProgressPercent(sampleVideos[0])), 38);
  assert.equal(getResumeProgressPercent(sampleVideos[1]), 0);
});

test('continue watching and recently played filter cleanly', () => {
  const cw = getContinueWatchingVideos(sampleVideos);
  assert.equal(cw.length, 1);
  assert.equal(cw[0].id, 'v1');

  const recent = getRecentlyPlayedVideos(sampleVideos, [
    { videoId: 'v2', playedAt: 900 },
    { videoId: 'v1', playedAt: 800 },
    { videoId: 'v2', playedAt: 700 },
  ]);
  assert.deepEqual(recent.map((v) => v.id), ['v2', 'v1']);
});

test('searchAndSortVideos filters and sorts by title, duration, size, and resolution', () => {
  assert.equal(searchAndSortVideos(sampleVideos, '1080', 'recent').length, 1);
  assert.equal(searchAndSortVideos(sampleVideos, '', 'recent', 'Trips').length, 2);
  assert.deepEqual(
    searchAndSortVideos(sampleVideos, '', 'title').map((v) => v.id),
    ['v2', 'v3', 'v1']
  );
  assert.deepEqual(
    searchAndSortVideos(sampleVideos, '', 'duration').map((v) => v.id),
    ['v1', 'v2', 'v3']
  );
  assert.deepEqual(
    searchAndSortVideos(sampleVideos, '', 'size').map((v) => v.id),
    ['v1', 'v3', 'v2']
  );
});

test('findActiveSubtitleWithOffset applies positive and negative sync offsets', () => {
  const cues = parseSubtitles('1\n00:00:02,000 --> 00:00:04,000\nHello subtitle\n');
  assert.equal(findActiveSubtitleWithOffset(cues, 3, 0), 'Hello subtitle');
  assert.equal(findActiveSubtitleWithOffset(cues, 3, 1.5), ''); // delayed by +1.5s -> cue starts at 3.5s
  assert.equal(findActiveSubtitleWithOffset(cues, 4, 1.5), 'Hello subtitle');
  assert.equal(findActiveSubtitleWithOffset(cues, 1.5, -1), 'Hello subtitle'); // advanced by -1s -> starts at 1s
});

test('video playlist reorder and queue navigation respect repeat and shuffle', () => {
  assert.deepEqual(reorderIds(['v1', 'v2', 'v3'], 0, 2), ['v2', 'v3', 'v1']);
  assert.equal(getNextVideoIndex(0, 3, 'off', false), 1);
  assert.equal(getNextVideoIndex(2, 3, 'off', false), -1);
  assert.equal(getNextVideoIndex(2, 3, 'all', false), 0);
  assert.equal(getNextVideoIndex(1, 3, 'one', false), 1);
  assert.equal(getNextVideoIndex(0, 3, 'off', true, () => 0.5), 1);
  assert.equal(getPreviousVideoIndex(0, 3, 'all'), 2);
  assert.equal(getPreviousVideoIndex(0, 3, 'off'), 0);
});

test('findExistingVideoMatch deduplicates videos by fingerprint and filename+size', () => {
  const pool: VideoItem[] = [
    { ...sampleVideos[0], fingerprint: 'fp-50000000-abc123' },
    sampleVideos[1],
  ];
  assert.equal(
    findExistingVideoMatch(pool, {
      fileName: 'Renamed Copy.mp4',
      sizeBytes: 50_000_000,
      fingerprint: 'fp-50000000-abc123',
    })?.id,
    'v1'
  );
  assert.equal(
    findExistingVideoMatch(pool, {
      fileName: 'city timelapse.webm',
      sizeBytes: 12_000_000,
    })?.id,
    'v2'
  );
  assert.equal(
    findExistingVideoMatch(pool, {
      fileName: 'Brand New.mp4',
      sizeBytes: 999,
      fingerprint: 'fp-999-xyz',
    }),
    undefined
  );
});
