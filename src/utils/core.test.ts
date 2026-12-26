import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTitleDisplayMode,
  clampSeek,
  cleanFileNameToTitle,
  detectAudioFormat,
  detectVideoFormat,
  extractFileNameTitle,
  filterSmartPlaylist,
  findActiveLyricIndex,
  findActiveSubtitle,
  findExistingTrackMatch,
  formatBytes,
  formatTime,
  getNextQueueIndex,
  getPreviousQueueIndex,
  migrateTrackRecord,
  parseLyrics,
  parseSubtitles,
  resolveTrackTitle,
  searchTracks,
} from './audioMath';
import {
  getAccessibleForeground,
  hexToRgba,
  isValidHexColor,
  normalizeHex,
} from './themeUtils';
import {
  createBackupPayload,
  DEFAULT_EQUALIZER_SETTINGS,
  DEFAULT_PLAYER_SETTINGS,
  exportPlaylistToJson,
  exportPlaylistToM3U,
  importPlaylistFromText,
  validateBackupPayload,
} from './backup';
import { DEFAULT_THEME_SETTINGS } from './themeUtils';
import type { AudioTrack, Playlist } from '../types/media';

const sampleTracks: AudioTrack[] = [
  {
    id: 't1',
    title: 'Midnight Echoes',
    artist: 'Nocturne Lab',
    album: 'Rain on Glass',
    genre: 'Ambient',
    duration: 185,
    folder: 'Samples',
    fileName: 'Nocturne Lab - Midnight Echoes.wav',
    mimeType: 'audio/wav',
    format: 'WAV',
    sizeBytes: 1024,
    favorite: true,
    playCount: 10,
    addedAt: 100,
    lastPlayedAt: 500,
  },
  {
    id: 't2',
    title: 'Velvet Horizon',
    artist: 'Kuro',
    album: 'Still Waters',
    genre: 'Downtempo',
    duration: 210,
    folder: 'Chill',
    fileName: 'Kuro - Velvet Horizon.mp3',
    mimeType: 'audio/mpeg',
    format: 'MP3',
    sizeBytes: 2048,
    favorite: false,
    playCount: 3,
    addedAt: 300,
    lastPlayedAt: 200,
  },
];

test('formatTime handles seconds, minutes, hours and invalid input', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(65), '1:05');
  assert.equal(formatTime(3725), '1:02:05');
  assert.equal(formatTime(-5), '0:00');
  assert.equal(formatTime(Number.NaN), '0:00');
});

test('formatBytes formats sizes cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
});

test('clampSeek clamps within [0, duration]', () => {
  assert.equal(clampSeek(-10, 100), 0);
  assert.equal(clampSeek(150, 100), 100);
  assert.equal(clampSeek(42, 100), 42);
  assert.equal(clampSeek(10, 0), 0);
});

test('format detection and filename cleanup work accurately', () => {
  assert.equal(detectAudioFormat('song.flac'), 'FLAC');
  assert.equal(detectAudioFormat('track.m4a'), 'M4A');
  assert.equal(detectVideoFormat('clip.mkv'), 'MKV');
  assert.equal(detectVideoFormat('movie.mov'), 'MOV');
  assert.equal(extractFileNameTitle('3a.m.mp3'), '3a.m');
  assert.equal(extractFileNameTitle('  3a.m.mp3  '), '3a.m');
  assert.equal(extractFileNameTitle('my  song.v2.flac'), 'my song.v2');
  assert.equal(extractFileNameTitle('Track_One.wav'), 'Track_One');
  assert.equal(extractFileNameTitle('noext'), 'noext');
  assert.deepEqual(cleanFileNameToTitle('Artist Name - Cool_Track.mp3'), {
    artist: 'Artist Name',
    title: 'Artist Name - Cool_Track',
  });
});

test('filename is always default over long embedded ID3 title and preference switches cleanly', () => {
  const longKoreanId3 = 'TOGITO - 3a.m / “너랑 만나는 건 지긋지긋하지만, 나는 너가 없으면 안돼” / 가사해석';
  const track: AudioTrack = {
    id: 't-3am',
    title: '3a.m',
    fileName: '3a.m.mp3',
    displayFileName: '3a.m',
    id3Title: longKoreanId3,
    artist: 'TOGITO',
    album: 'Offline Tape',
    genre: 'Indie',
    duration: 195,
    folder: 'Imported Music',
    mimeType: 'audio/mpeg',
    format: 'MP3',
    sizeBytes: 4096000,
    favorite: true,
    playCount: 5,
    addedAt: 1000,
  };

  // Default mode uses exact filename without extension
  assert.equal(resolveTrackTitle(track, 'filename'), '3a.m');
  // Switching preference to ID3 uses stored embedded metadata
  assert.equal(resolveTrackTitle(track, 'id3'), longKoreanId3);

  const switchedToId3 = applyTitleDisplayMode([track], 'id3');
  assert.equal(switchedToId3[0].title, longKoreanId3);
  const switchedBack = applyTitleDisplayMode(switchedToId3, 'filename');
  assert.equal(switchedBack[0].title, '3a.m');

  // Search works across both filename and ID3 title
  assert.equal(searchTracks([track], '3a.m').length, 1);
  assert.equal(searchTracks([track], '지긋지긋').length, 1);
});

test('existing legacy library tracks migrate stale ID3 titles while preserving metadata', () => {
  const longKoreanId3 = 'TOGITO - 3a.m / “너랑 만나는 건 지긋지긋하지만, 나는 너가 없으면 안돼” / 가사해석';
  const legacyTrack: AudioTrack = {
    id: 'legacy-1',
    title: longKoreanId3,
    fileName: '3a.m.mp3',
    artist: 'TOGITO',
    album: 'Singles',
    genre: 'Pop',
    duration: 210,
    folder: 'Music',
    mimeType: 'audio/mpeg',
    format: 'MP3',
    sizeBytes: 5120000,
    favorite: true,
    playCount: 12,
    addedAt: 50,
    lastPlayedAt: 99,
  };

  const { track: migrated, changed } = migrateTrackRecord(legacyTrack, 'filename');
  assert.equal(changed, true);
  assert.equal(migrated.title, '3a.m');
  assert.equal(migrated.displayFileName, '3a.m');
  assert.equal(migrated.id3Title, longKoreanId3);
  assert.equal(migrated.artist, 'TOGITO');
  assert.equal(migrated.favorite, true);
  assert.equal(migrated.playCount, 12);
  assert.equal(migrated.lastPlayedAt, 99);
});

test('findExistingTrackMatch deduplicates renamed reimports by fingerprint and legacy metadata', () => {
  const existing: AudioTrack[] = [
    {
      id: 'orig-1',
      title: 'old_long_name',
      fileName: 'old_long_name.mp3',
      displayFileName: 'old_long_name',
      id3Title: 'TOGITO - 3a.m',
      fingerprint: 'fp-4096-abc123',
      artist: 'TOGITO',
      album: 'Local',
      genre: 'Indie',
      duration: 195,
      folder: 'Imported Music',
      mimeType: 'audio/mpeg',
      format: 'MP3',
      sizeBytes: 4096,
      favorite: true,
      playCount: 3,
      addedAt: 1,
    },
    {
      id: 'legacy-2',
      title: 'Old Cached Title',
      fileName: 'original.mp3',
      id3Title: 'Rare Embedded Tag',
      artist: 'Artist',
      album: 'Album',
      genre: 'Rock',
      duration: 120,
      folder: 'Music',
      mimeType: 'audio/mpeg',
      format: 'MP3',
      sizeBytes: 2048,
      favorite: false,
      playCount: 1,
      addedAt: 2,
    },
  ];

  // Renamed file with matching binary fingerprint updates orig-1
  const matchRenamed = findExistingTrackMatch(existing, {
    fileName: '3a.m.mp3',
    sizeBytes: 4096,
    fingerprint: 'fp-4096-abc123',
    id3Title: 'TOGITO - 3a.m',
  });
  assert.equal(matchRenamed?.id, 'orig-1');

  // Legacy track without fingerprint matches by size + ID3 title
  const matchLegacy = findExistingTrackMatch(existing, {
    fileName: 'renamed-copy.mp3',
    sizeBytes: 2048,
    fingerprint: 'fp-2048-newfp',
    id3Title: 'Rare Embedded Tag',
  });
  assert.equal(matchLegacy?.id, 'legacy-2');

  // Distinct file does not falsely match
  const noMatch = findExistingTrackMatch(existing, {
    fileName: 'different.mp3',
    sizeBytes: 9999,
    fingerprint: 'fp-9999-xyz',
    id3Title: 'Another Song',
  });
  assert.equal(noMatch, undefined);
});

test('queue next/previous logic respects repeat and shuffle', () => {
  assert.equal(getNextQueueIndex(0, 3, 'off', false), 1);
  assert.equal(getNextQueueIndex(2, 3, 'off', false), -1);
  assert.equal(getNextQueueIndex(2, 3, 'all', false), 0);
  assert.equal(getNextQueueIndex(1, 3, 'one', false), 1);
  assert.equal(getNextQueueIndex(1, 3, 'off', true, () => 0.4), 2);
  assert.equal(getPreviousQueueIndex(0, 3, 'all'), 2);
  assert.equal(getPreviousQueueIndex(0, 3, 'off'), 0);
  assert.equal(getPreviousQueueIndex(2, 3, 'off'), 1);
});

test('smart playlists filter accurately', () => {
  assert.equal(filterSmartPlaylist(sampleTracks, 'favorites').length, 1);
  assert.equal(filterSmartPlaylist(sampleTracks, 'lossless-hq')[0].id, 't1');
  assert.equal(filterSmartPlaylist(sampleTracks, 'most-played')[0].id, 't1');
  assert.equal(filterSmartPlaylist(sampleTracks, 'recently-added')[0].id, 't2');
});

test('LRC lyrics and SRT subtitles parse and resolve active cues', () => {
  const lrc = '[00:00.00] Intro\n[00:05.50] Verse one\n[00:12.00] Chorus';
  const lines = parseLyrics(lrc);
  assert.equal(lines.length, 3);
  assert.equal(findActiveLyricIndex(lines, 1), 0);
  assert.equal(findActiveLyricIndex(lines, 6), 1);
  assert.equal(findActiveLyricIndex(lines, 15), 2);

  const srt = '1\n00:00:01,000 --> 00:00:04,000\nHello offline world\n\n2\n00:00:05,000 --> 00:00:08,000\nSecond line';
  const cues = parseSubtitles(srt);
  assert.equal(cues.length, 2);
  assert.equal(findActiveSubtitle(cues, 2.5), 'Hello offline world');
  assert.equal(findActiveSubtitle(cues, 4.5), '');
});

test('searchTracks matches title, artist, album, folder, and format', () => {
  assert.equal(searchTracks(sampleTracks, 'velvet').length, 1);
  assert.equal(searchTracks(sampleTracks, 'wav')[0].id, 't1');
  assert.equal(searchTracks(sampleTracks, 'chill')[0].id, 't2');
  assert.equal(searchTracks(sampleTracks, '').length, 2);
});

test('theme utilities validate, normalize, and compute accessible foreground', () => {
  assert.equal(isValidHexColor('#1DB954'), true);
  assert.equal(isValidHexColor('#fff'), true);
  assert.equal(isValidHexColor('not-a-color'), false);
  assert.equal(normalizeHex('#0f8'), '#00FF88');
  assert.equal(getAccessibleForeground('#FFFFFF'), '#0A0A0B');
  assert.equal(getAccessibleForeground('#000000'), '#FFFFFF');
  assert.equal(hexToRgba('#1DB954', 0.5), 'rgba(29, 185, 84, 0.5)');
});

test('backup and playlist export/import round-trip safely', () => {
  const pl: Playlist = {
    id: 'pl1',
    name: 'Roadtrip',
    description: 'Late drive',
    trackIds: ['t1', 't2'],
    createdAt: 1,
    updatedAt: 2,
  };
  const payload = createBackupPayload(
    DEFAULT_THEME_SETTINGS,
    DEFAULT_PLAYER_SETTINGS,
    DEFAULT_EQUALIZER_SETTINGS,
    [pl]
  );
  const validated = validateBackupPayload(JSON.stringify(payload));
  assert.ok(validated);
  assert.equal(validated.playlists[0].name, 'Roadtrip');
  assert.equal(validated.player.titleDisplayMode, 'filename');
  assert.equal(validateBackupPayload('{"bad":true}'), null);

  const id3Payload = createBackupPayload(
    DEFAULT_THEME_SETTINGS,
    { ...DEFAULT_PLAYER_SETTINGS, titleDisplayMode: 'id3' },
    DEFAULT_EQUALIZER_SETTINGS,
    [pl]
  );
  const validatedId3 = validateBackupPayload(JSON.stringify(id3Payload));
  assert.equal(validatedId3?.player.titleDisplayMode, 'id3');

  const json = exportPlaylistToJson(pl, sampleTracks);
  const importedFromJson = importPlaylistFromText(json, sampleTracks);
  assert.ok(importedFromJson);
  assert.deepEqual(importedFromJson.trackIds, ['t1', 't2']);

  const m3u = exportPlaylistToM3U(pl, sampleTracks);
  const importedFromM3u = importPlaylistFromText(m3u, sampleTracks);
  assert.ok(importedFromM3u);
  assert.equal(importedFromM3u.name, 'Roadtrip');
  assert.deepEqual(importedFromM3u.trackIds, ['t1', 't2']);
});
