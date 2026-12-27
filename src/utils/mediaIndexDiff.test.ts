import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudioTrack, VideoItem } from '../types/media';
import {
  diffMediaStoreAudio,
  diffMediaStoreVideos,
  type MediaStoreEntry,
} from './mediaIndexDiff';

const BASE_AUDIO_ENTRY: MediaStoreEntry = {
  id: '101',
  uri: 'content://media/external/audio/media/101',
  name: '01_Night_Drive.mp3',
  title: 'Night Drive (Official Audio)',
  mimeType: 'audio/mpeg',
  size: 4_500_000,
  duration: 215_400,
  dateModified: 1_700_000_000_000,
  folder: 'Music/Synthwave/',
  artist: 'Midnight Runner',
  album: 'Neon Roads',
  mediaType: 'audio',
};

const BASE_VIDEO_ENTRY: MediaStoreEntry = {
  id: '202',
  uri: 'content://media/external/video/media/202',
  name: 'Concert_Clip.mp4',
  title: 'Concert Clip',
  mimeType: 'video/mp4',
  size: 42_000_000,
  duration: 125_000,
  dateModified: 1_700_000_100_000,
  folder: 'Movies/',
  width: 1280,
  height: 720,
  mediaType: 'video',
};

test('diffMediaStoreAudio adds new tracks using filename-first title and keeps id3Title separate', () => {
  const res = diffMediaStoreAudio([], [BASE_AUDIO_ENTRY], 'filename', { now: 1234 });
  assert.equal(res.added, 1);
  assert.equal(res.updated, 0);
  assert.equal(res.unchanged, 0);
  assert.equal(res.removed, 0);
  assert.equal(res.changed, true);

  const track = res.nextItems[0];
  assert.equal(track.id, 'ms-a-101');
  assert.equal(track.title, '01_Night_Drive');
  assert.equal(track.displayFileName, '01_Night_Drive');
  assert.equal(track.id3Title, 'Night Drive (Official Audio)');
  assert.equal(track.artist, 'Midnight Runner');
  assert.equal(track.album, 'Neon Roads');
  assert.equal(track.duration, 215.4);
  assert.equal(track.folder, 'Music/Synthwave');
  assert.equal(track.nativeUri, BASE_AUDIO_ENTRY.uri);
  assert.equal(track.source, 'mediastore');
  assert.equal(track.blobStored, false);
  assert.equal(track.missingFile, false);
  assert.equal(track.addedAt, 1234);
});

test('diffMediaStoreAudio returns exact same array reference when nothing changed', () => {
  const first = diffMediaStoreAudio([], [BASE_AUDIO_ENTRY], 'filename', { now: 1000 });
  const second = diffMediaStoreAudio(first.nextItems, [BASE_AUDIO_ENTRY], 'filename', { now: 2000 });

  assert.equal(second.changed, false);
  assert.equal(second.added, 0);
  assert.equal(second.updated, 0);
  assert.equal(second.unchanged, 1);
  assert.equal(second.removed, 0);
  assert.strictEqual(second.nextItems, first.nextItems);
});

test('diffMediaStoreAudio updates changed metadata while preserving user stats and custom fields', () => {
  const existing: AudioTrack[] = [
    {
      id: 'ms-a-101',
      title: 'My Custom Title',
      artist: 'Midnight Runner',
      album: 'Neon Roads',
      genre: 'Synth',
      duration: 215.4,
      folder: 'Music/Synthwave',
      fileName: '01_Night_Drive.mp3',
      displayFileName: '01_Night_Drive',
      id3Title: 'Night Drive (Official Audio)',
      customTitle: 'My Custom Title',
      lyrics: '[00:01.00] Hello world',
      artworkUrl: 'data:image/jpeg;base64,abc',
      mimeType: 'audio/mpeg',
      format: 'MP3',
      sizeBytes: 4_500_000,
      favorite: true,
      playCount: 17,
      lastPlayedAt: 5000,
      addedAt: 1000,
      blobStored: false,
      missingFile: true,
      nativeUri: BASE_AUDIO_ENTRY.uri,
      source: 'mediastore',
      dateModified: 1_700_000_000_000,
      mediaStoreId: '101',
    },
  ];

  const updatedEntry: MediaStoreEntry = {
    ...BASE_AUDIO_ENTRY,
    folder: 'Music/Favorites/',
    dateModified: 1_700_000_999_000,
    artworkUri: 'content://media/external/audio/albumart/55',
  };

  const res = diffMediaStoreAudio(existing, [updatedEntry], 'filename');
  assert.equal(res.changed, true);
  assert.equal(res.updated, 1);
  assert.equal(res.added, 0);

  const track = res.nextItems[0];
  assert.equal(track.id, 'ms-a-101');
  assert.equal(track.folder, 'Music/Favorites');
  assert.equal(track.dateModified, 1_700_000_999_000);
  assert.equal(track.missingFile, false);
  assert.equal(track.favorite, true);
  assert.equal(track.playCount, 17);
  assert.equal(track.lastPlayedAt, 5000);
  assert.equal(track.customTitle, 'My Custom Title');
  assert.equal(track.title, 'My Custom Title');
  assert.equal(track.lyrics, '[00:01.00] Hello world');
  assert.equal(track.artworkUrl, 'data:image/jpeg;base64,abc');
  assert.equal(track.nativeArtworkUri, 'content://media/external/audio/albumart/55');
});

test('diffMediaStoreAudio links existing blob record by filename+size without duplication and preserves blob source', () => {
  const existingBlob: AudioTrack[] = [
    {
      id: 'local-42',
      title: '01_Night_Drive',
      artist: 'Local Artist',
      album: 'Local Library',
      genre: 'Local Audio',
      duration: 215.4,
      folder: 'Imported',
      fileName: '01_Night_Drive.mp3',
      mimeType: 'audio/mpeg',
      format: 'MP3',
      sizeBytes: 4_500_000,
      favorite: true,
      playCount: 5,
      addedAt: 999,
      blobStored: true,
      missingFile: false,
    },
  ];

  const res = diffMediaStoreAudio(existingBlob, [BASE_AUDIO_ENTRY], 'filename');
  assert.equal(res.nextItems.length, 1);
  assert.equal(res.added, 0);
  assert.equal(res.updated, 1);
  assert.equal(res.nextItems[0].id, 'local-42');
  assert.equal(res.nextItems[0].nativeUri, BASE_AUDIO_ENTRY.uri);
  assert.equal(res.nextItems[0].blobStored, true);
  assert.equal(res.nextItems[0].source, 'blob');
  assert.equal(res.nextItems[0].playCount, 5);
  assert.equal(res.nextItems[0].favorite, true);
});

test('diffMediaStoreAudio marks only missing mediastore tracks and respects allowRemovals=false', () => {
  const existing: AudioTrack[] = [
    {
      id: 'ms-a-101',
      title: '01_Night_Drive',
      artist: 'Midnight Runner',
      album: 'Neon Roads',
      genre: 'Local Audio',
      duration: 215.4,
      folder: 'Music',
      fileName: '01_Night_Drive.mp3',
      mimeType: 'audio/mpeg',
      format: 'MP3',
      sizeBytes: 4_500_000,
      favorite: false,
      playCount: 2,
      addedAt: 1000,
      blobStored: false,
      missingFile: false,
      nativeUri: BASE_AUDIO_ENTRY.uri,
      source: 'mediastore',
    },
    {
      id: 'local-blob',
      title: 'Imported Track',
      artist: 'Local Artist',
      album: 'Local Library',
      genre: 'Local Audio',
      duration: 180,
      folder: 'Manual SAF',
      fileName: 'Imported Track.mp3',
      mimeType: 'audio/mpeg',
      format: 'MP3',
      sizeBytes: 3_000_000,
      favorite: false,
      playCount: 9,
      addedAt: 1000,
      blobStored: true,
      missingFile: false,
      source: 'saf',
    },
  ];

  // When allowRemovals is false (e.g. partial permission grant), nothing gets marked missing
  const guarded = diffMediaStoreAudio(existing, [], 'filename', { allowRemovals: false });
  assert.equal(guarded.changed, false);
  assert.equal(guarded.removed, 0);
  assert.strictEqual(guarded.nextItems, existing);

  // When allowRemovals is true, only the mediastore track is marked missing
  const pruned = diffMediaStoreAudio(existing, [], 'filename', { allowRemovals: true });
  assert.equal(pruned.changed, true);
  assert.equal(pruned.removed, 1);
  assert.equal(pruned.nextItems.find((t) => t.id === 'ms-a-101')?.missingFile, true);
  assert.equal(pruned.nextItems.find((t) => t.id === 'local-blob')?.missingFile, false);
});

test('diffMediaStoreVideos adds, updates, preserves resume/subtitles, and skips unchanged arrays', () => {
  const first = diffMediaStoreVideos([], [BASE_VIDEO_ENTRY], { now: 500 });
  assert.equal(first.added, 1);
  assert.equal(first.changed, true);
  assert.equal(first.nextItems[0].width, 1280);
  assert.equal(first.nextItems[0].height, 720);
  assert.equal(first.nextItems[0].duration, 125);
  assert.equal(first.nextItems[0].folder, 'Movies');
  assert.equal(first.nextItems[0].nativeUri, BASE_VIDEO_ENTRY.uri);
  assert.equal(first.nextItems[0].source, 'mediastore');

  const unchangedRes = diffMediaStoreVideos(first.nextItems, [BASE_VIDEO_ENTRY]);
  assert.equal(unchangedRes.changed, false);
  assert.strictEqual(unchangedRes.nextItems, first.nextItems);

  const withUserData: VideoItem[] = [
    {
      ...first.nextItems[0],
      favorite: true,
      playCount: 4,
      lastPosition: 63.5,
      subtitleName: 'concert.srt',
      subtitleText: '1\n00:00:01,000 --> 00:00:03,000\nHello',
      subtitleOffset: -0.5,
      posterUrl: 'data:image/jpeg;base64,thumb',
    },
  ];
  const movedRes = diffMediaStoreVideos(withUserData, [
    { ...BASE_VIDEO_ENTRY, folder: 'DCIM/Camera/', width: 1920, height: 1080 },
  ]);
  assert.equal(movedRes.changed, true);
  assert.equal(movedRes.updated, 1);
  const v = movedRes.nextItems[0];
  assert.equal(v.folder, 'DCIM/Camera');
  assert.equal(v.width, 1920);
  assert.equal(v.height, 1080);
  assert.equal(v.favorite, true);
  assert.equal(v.playCount, 4);
  assert.equal(v.lastPosition, 63.5);
  assert.equal(v.subtitleName, 'concert.srt');
  assert.equal(v.subtitleOffset, -0.5);
  assert.equal(v.posterUrl, 'data:image/jpeg;base64,thumb');
});
