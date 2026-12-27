import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AudioTrack,
  EqualizerSettings,
  HistoryEntry,
  LibraryTab,
  NavSection,
  PlayerSettings,
  Playlist,
  RepeatMode,
  ThemeSettings,
  VideoHistoryEntry,
  VideoItem,
  VideoPlaylist,
  VideoSettings,
} from './types/media';
import {
  applyTitleDisplayMode,
  detectAudioFormat,
  detectVideoFormat,
  extractFileNameTitle,
  findExistingTrackMatch,
  getNextQueueIndex,
  getPreviousQueueIndex,
  migrateTrackRecord,
  resolveTrackTitle,
} from './utils/audioMath';
import { extractAudioMetadata } from './utils/metadataParser';
import {
  applyThemeToDocument,
  DEFAULT_THEME_SETTINGS,
  hexToRgba,
} from './utils/themeUtils';
import {
  createBackupPayload,
  DEFAULT_EQUALIZER_SETTINGS,
  DEFAULT_PLAYER_SETTINGS,
  importPlaylistFromText,
  validateBackupPayload,
} from './utils/backup';
import {
  DEFAULT_VIDEO_SETTINGS,
  findExistingVideoMatch,
  reorderIds,
} from './utils/videoUtils';
import {
  applyPerformanceToDocument,
  normalizePerformanceProfile,
  resolveEffectivePerfConfig,
  yieldToMain,
} from './utils/performance';
import {
  diffMediaStoreAudio,
  diffMediaStoreVideos,
} from './utils/mediaIndexDiff';
import {
  buildWindowedNativeQueue,
  resolveNativeArtworkPayload,
  shouldUseWebMediaSession,
} from './utils/nativeQueue';
import {
  clearAllStorage,
  computeAudioFingerprint,
  deleteMediaBlob,
  flushPendingMetaSaves,
  getMediaBlob,
  getMeta,
  isSupportedAudioFile,
  isSupportedVideoFile,
  listMediaBlobIds,
  readAudioDuration,
  readVideoMetadataAndThumbnail,
  saveMediaBlob,
  scheduleMetaSave,
  scanFolderWithPicker,
  type ScannedFile,
} from './platform/storageBridge';
import {
  bindMediaSessionHandlers,
  clearMediaSession,
  updateMediaSessionMetadata,
  updateMediaSessionPlaybackState,
} from './platform/mediaSessionBridge';
import { extractDominantColor } from './platform/colorExtractor';
import { isNativeMediaPlaybackAvailable, nativeMediaPlayback } from './platform/nativeMediaPlayback';
import {
  advancePlaySession,
  createPlaySession,
  markSessionSeek,
  type PlaySessionState,
} from './utils/playCount';
import { useAudioEngine } from './hooks/useAudioEngine';
import { PlaybackTimeStore } from './hooks/usePlaybackTime';
import { DesktopSidebar, MobileBottomNav } from './components/NavigationShell';
import { MiniPlayer } from './components/MiniPlayer';
import { HomeView } from './components/HomeView';
import { SearchView } from './components/SearchView';
import { LibraryView } from './components/LibraryView';
import { PlaylistsView } from './components/PlaylistsView';
import { SettingsView } from './components/SettingsView';
import { NowPlayingModal } from './components/NowPlayingModal';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { MetadataModal } from './components/MetadataModal';
import { VybeLogo } from './components/VybeLogo';

// IndexedDB meta keys (primary source of truth for offline library & settings)
const IDB_TRACKS = 'tracks_meta_v2';
const IDB_VIDEOS = 'videos_meta_v2';
const IDB_PLAYLISTS = 'playlists_v2';
const IDB_HISTORY = 'history_v2';
const IDB_THEME = 'theme_settings_v2';
const IDB_PLAYER = 'player_settings_v2';
const IDB_EQ = 'eq_settings_v2';
const IDB_VOLUME = 'volume_v2';
const IDB_VIDEO_PLAYLISTS = 'video_playlists_v1';
const IDB_VIDEO_HISTORY = 'video_history_v1';
const IDB_VIDEO_SETTINGS = 'video_settings_v1';
const IDB_LAST_SCAN = 'last_mediastore_scan_v1';

// Mirrored lightweight keys in localStorage solely for zero-flash initial paint in index.html
const LS_THEME = 'vybe_theme_settings_v1';
const LS_PERF = 'vybe_perf_mode_v1';

// Legacy demo keys to clean up on upgrade
const LEGACY_KEYS = [
  'vybe_tracks_meta_v1',
  'vybe_videos_meta_v1',
  'vybe_playlists_v1',
  'vybe_history_v1',
  'vybe_player_settings_v1',
  'vybe_eq_settings_v1',
];

function readThemeBoot(): ThemeSettings {
  try {
    const raw = localStorage.getItem(LS_THEME);
    if (!raw) return DEFAULT_THEME_SETTINGS;
    return { ...DEFAULT_THEME_SETTINGS, ...(JSON.parse(raw) as Partial<ThemeSettings>) };
  } catch {
    return DEFAULT_THEME_SETTINGS;
  }
}

export default function App() {
  const autoMediaScanStartedRef = useRef(false);
  const mediaScanInFlightRef = useRef(false);
  const [hydrated, setHydrated] = useState(false);
  const [isScanningMedia, setIsScanningMedia] = useState(false);
  const [lastMediaScanAt, setLastMediaScanAt] = useState<number | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>('home');
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('tracks');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);

  const [theme, setTheme] = useState<ThemeSettings>(readThemeBoot);
  const [playerSettings, setPlayerSettings] = useState<PlayerSettings>(DEFAULT_PLAYER_SETTINGS);
  const [equalizer, setEqualizer] = useState<EqualizerSettings>(DEFAULT_EQUALIZER_SETTINGS);

  const [tracks, setTracks] = useState<AudioTrack[]>([]);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [videoPlaylists, setVideoPlaylists] = useState<VideoPlaylist[]>([]);
  const [videoHistory, setVideoHistory] = useState<VideoHistoryEntry[]>([]);
  const [videoSettings, setVideoSettings] = useState<VideoSettings>(DEFAULT_VIDEO_SETTINGS);
  const [videoQueueIds, setVideoQueueIds] = useState<string[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  // Playback state (high-frequency currentTime & duration live in timeStore to avoid root re-renders!)
  const timeStore = useMemo(() => new PlaybackTimeStore(), []);
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(0.82);
  const [isMuted, setIsMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [dynamicAccent, setDynamicAccent] = useState<string | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [playbackContext, setPlaybackContext] = useState<{ label: string; name: string }>({
    label: 'PLAYING FROM LOCAL LIBRARY',
    name: 'Imported Music',
  });

  const perfConfig = useMemo(
    () =>
      resolveEffectivePerfConfig(
        playerSettings.performanceProfile,
        playerSettings.lowEndDeviceMode,
        playerSettings.lowRamMode
      ),
    [
      playerSettings.performanceProfile,
      playerSettings.lowEndDeviceMode,
      playerSettings.lowRamMode,
    ]
  );

  // Modals & hidden file inputs
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [editingTrack, setEditingTrack] = useState<AudioTrack | null>(null);
  const [toast, setToast] = useState<string>('');

  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const nativePlaybackActiveRef = useRef(false);
  const notificationPermRequestedRef = useRef(false);
  const trackLoadSeqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 3400);
  }, []);

  // Hydrate entire offline library, playlists, and settings from IndexedDB on boot
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        // Clear any legacy demo localStorage entries from earlier prototype builds
        for (const key of LEGACY_KEYS) {
          localStorage.removeItem(key);
        }
      } catch {
        // ignore
      }

      const [
        savedTracks,
        savedVideos,
        savedVideoPlaylists,
        savedVideoHistory,
        savedVideoSettings,
        savedPlaylists,
        savedHistory,
        savedTheme,
        savedPlayer,
        savedEq,
        savedVolume,
        savedLastScan,
        blobIds,
      ] = await Promise.all([
        getMeta<AudioTrack[]>(IDB_TRACKS),
        getMeta<VideoItem[]>(IDB_VIDEOS),
        getMeta<VideoPlaylist[]>(IDB_VIDEO_PLAYLISTS),
        getMeta<VideoHistoryEntry[]>(IDB_VIDEO_HISTORY),
        getMeta<VideoSettings>(IDB_VIDEO_SETTINGS),
        getMeta<Playlist[]>(IDB_PLAYLISTS),
        getMeta<HistoryEntry[]>(IDB_HISTORY),
        getMeta<ThemeSettings>(IDB_THEME),
        getMeta<PlayerSettings>(IDB_PLAYER),
        getMeta<EqualizerSettings>(IDB_EQ),
        getMeta<number>(IDB_VOLUME),
        getMeta<number>(IDB_LAST_SCAN),
        listMediaBlobIds(),
      ]);

      if (!active) return;

      const effectivePlayerSettings: PlayerSettings = savedPlayer
        ? {
            ...DEFAULT_PLAYER_SETTINGS,
            ...savedPlayer,
            titleDisplayMode: savedPlayer.titleDisplayMode === 'id3' ? 'id3' : 'filename',
            performanceProfile: normalizePerformanceProfile(savedPlayer.performanceProfile),
            lowEndDeviceMode: Boolean(savedPlayer.lowEndDeviceMode),
          }
        : DEFAULT_PLAYER_SETTINGS;

      const titleMode = effectivePlayerSettings.titleDisplayMode;

      // Never keep fake demo items; migrate legacy records to separated filename/ID3 schema
      // and verify every real item has either an IndexedDB Blob or a native MediaStore/SAF URI
      const verifiedTracks = (savedTracks ?? [])
        .filter((t) => !t.isSample)
        .map((t) => {
          const { track: migrated } = migrateTrackRecord(t, titleMode);
          const hasBlob = blobIds.has(migrated.id);
          return {
            ...migrated,
            blobStored: hasBlob,
            missingFile: !migrated.nativeUri && !hasBlob,
          };
        });

      // Backfill missing fingerprints sequentially only for local-blob tracks (skip metadata-only MediaStore entries)
      const tracksWithFingerprints: AudioTrack[] = [];
      for (const t of verifiedTracks) {
        if (t.fingerprint || t.missingFile || (t.nativeUri && !t.blobStored)) {
          tracksWithFingerprints.push(t);
          continue;
        }
        const blob = await getMediaBlob(t.id);
        if (!blob) {
          tracksWithFingerprints.push(t);
          continue;
        }
        try {
          const fingerprint = await computeAudioFingerprint(blob);
          tracksWithFingerprints.push({ ...t, fingerprint });
        } catch {
          tracksWithFingerprints.push(t);
        }
        await yieldToMain();
        if (!active) return;
      }

      if (!active) return;

      const verifiedVideos = (savedVideos ?? [])
        .filter((v) => !v.isSample)
        .map((v) => {
          const hasBlob = blobIds.has(v.id);
          return {
            ...v,
            blobStored: hasBlob,
            missingFile: !v.nativeUri && !hasBlob,
          };
        });

      const validVideoIds = new Set(verifiedVideos.map((v) => v.id));
      const cleanVideoPlaylists = (savedVideoPlaylists ?? []).map((pl) => ({
        ...pl,
        videoIds: pl.videoIds.filter((id) => validVideoIds.has(id)),
      }));
      const cleanVideoHistory = (savedVideoHistory ?? []).filter((h) =>
        validVideoIds.has(h.videoId)
      );

      const validTrackIds = new Set(tracksWithFingerprints.map((t) => t.id));
      const cleanPlaylists = (savedPlaylists ?? []).map((p) => ({
        ...p,
        trackIds: p.trackIds.filter((id) => validTrackIds.has(id)),
      }));
      const cleanHistory = (savedHistory ?? []).filter((h) => validTrackIds.has(h.trackId));

      setTracks(tracksWithFingerprints);
      setVideos(verifiedVideos);
      setVideoPlaylists(cleanVideoPlaylists);
      setVideoHistory(cleanVideoHistory);
      setVideoQueueIds(verifiedVideos.map((v) => v.id));
      if (savedVideoSettings) {
        setVideoSettings({
          ...DEFAULT_VIDEO_SETTINGS,
          ...savedVideoSettings,
          subtitleStyle: {
            ...DEFAULT_VIDEO_SETTINGS.subtitleStyle,
            ...(savedVideoSettings.subtitleStyle ?? {}),
          },
        });
      }
      setPlaylists(cleanPlaylists);
      setHistory(cleanHistory);
      setQueueIds(tracksWithFingerprints.map((t) => t.id));
      setCurrentTrackId(tracksWithFingerprints[0]?.id ?? null);
      timeStore.reset(tracksWithFingerprints[0]?.duration ?? 0);

      if (savedTheme) {
        setTheme({ ...DEFAULT_THEME_SETTINGS, ...savedTheme });
        try {
          localStorage.setItem(LS_THEME, JSON.stringify({ ...DEFAULT_THEME_SETTINGS, ...savedTheme }));
        } catch {
          // ignore
        }
      }
      setPlayerSettings(effectivePlayerSettings);
      if (savedEq) setEqualizer({ ...DEFAULT_EQUALIZER_SETTINGS, ...savedEq });
      if (typeof savedVolume === 'number' && Number.isFinite(savedVolume)) {
        setVolume(Math.max(0, Math.min(1, savedVolume)));
      }
      if (typeof savedLastScan === 'number' && Number.isFinite(savedLastScan)) {
        setLastMediaScanAt(savedLastScan);
      }

      setHydrated(true);
    })();

    return () => {
      active = false;
    };
  }, []);

  // Reset scroll position when switching primary navigation sections
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [activeSection, libraryTab, selectedPlaylistId]);

  // Apply performance profile to document root & mirror to localStorage for zero-flash boot
  useEffect(() => {
    applyPerformanceToDocument(perfConfig);
    try {
      localStorage.setItem(
        LS_PERF,
        JSON.stringify({
          profile: perfConfig.profile,
          lowEnd: perfConfig.lowEndActive,
        })
      );
    } catch {
      // ignore
    }
  }, [perfConfig]);

  // Persist state slices to IndexedDB in coalesced batches after initial hydration
  useEffect(() => {
    if (!hydrated) return;
    scheduleMetaSave(IDB_THEME, theme, 250);
    try {
      localStorage.setItem(LS_THEME, JSON.stringify(theme));
    } catch {
      // ignore quota
    }
  }, [theme, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    scheduleMetaSave(IDB_PLAYER, playerSettings, 200);
  }, [playerSettings, hydrated]);

  // Immediately re-resolve track titles when display preference changes
  useEffect(() => {
    if (!hydrated) return;
    setTracks((prev) => applyTitleDisplayMode(prev, playerSettings.titleDisplayMode));
  }, [playerSettings.titleDisplayMode, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    scheduleMetaSave(IDB_EQ, equalizer, 350);
  }, [equalizer, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    scheduleMetaSave(IDB_VOLUME, volume, 450);
  }, [volume, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    scheduleMetaSave(IDB_TRACKS, tracks, 600);
  }, [tracks, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    scheduleMetaSave(IDB_VIDEOS, videos, 600);
  }, [videos, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    scheduleMetaSave(IDB_PLAYLISTS, playlists, 350);
  }, [playlists, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    scheduleMetaSave(IDB_HISTORY, history.slice(0, 80), 600);
  }, [history, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    scheduleMetaSave(IDB_VIDEO_PLAYLISTS, videoPlaylists, 350);
  }, [videoPlaylists, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    scheduleMetaSave(IDB_VIDEO_HISTORY, videoHistory.slice(0, 80), 600);
  }, [videoHistory, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    scheduleMetaSave(IDB_VIDEO_SETTINGS, videoSettings, 400);
  }, [videoSettings, hydrated]);

  const currentTrack = useMemo(
    () => tracks.find((t) => t.id === currentTrackId) ?? null,
    [tracks, currentTrackId]
  );

  const currentQueueIndex = useMemo(
    () => (currentTrackId ? queueIds.indexOf(currentTrackId) : -1),
    [queueIds, currentTrackId]
  );

  const queueTracks = useMemo(() => {
    const map = new Map(tracks.map((t) => [t.id, t]));
    return queueIds.map((id) => map.get(id)).filter((t): t is AudioTrack => Boolean(t));
  }, [queueIds, tracks]);

  // Apply theme + optional dynamic artwork color
  useEffect(() => {
    applyThemeToDocument(theme, dynamicAccent);
  }, [theme, dynamicAccent]);

  useEffect(() => {
    if (
      !perfConfig.enableDynamicAccent ||
      !theme.dynamicArtworkColor ||
      !currentTrack?.artworkUrl
    ) {
      setDynamicAccent(null);
      return;
    }
    let active = true;
    extractDominantColor(currentTrack.artworkUrl).then((hex) => {
      if (active) setDynamicAccent(hex);
    });
    return () => {
      active = false;
    };
  }, [perfConfig.enableDynamicAccent, theme.dynamicArtworkColor, currentTrack?.artworkUrl]);

  const handleTrackEndedRef = useRef<() => void>(() => {});
  const currentTrackIdRef = useRef<string | null>(currentTrackId);
  currentTrackIdRef.current = currentTrackId;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const videosRef = useRef(videos);
  videosRef.current = videos;
  const playerSettingsRef = useRef(playerSettings);
  playerSettingsRef.current = playerSettings;
  const playSessionRef = useRef<PlaySessionState>(createPlaySession());

  const recordPlayProgress = useCallback(
    (trackId: string, t: number, durationOverride: number, playing: boolean) => {
      const track = tracksRef.current.find((item) => item.id === trackId);
      const duration = durationOverride || timeStore.getSnapshot().duration || track?.duration || 0;
      const { nextState, shouldIncrement } = advancePlaySession(
        playSessionRef.current,
        trackId,
        t,
        duration,
        playing
      );
      playSessionRef.current = nextState;
      if (shouldIncrement) {
        const now = Date.now();
        setTracks((prev) =>
          prev.map((item) =>
            item.id === trackId
              ? { ...item, playCount: (item.playCount ?? 0) + 1, lastPlayedAt: now }
              : item
          )
        );
      }
    },
    [timeStore]
  );

  const handleEngineTimeUpdate = useCallback(
    (t: number) => {
      if (nativePlaybackActiveRef.current) return;
      timeStore.setTime(t);
      const cid = currentTrackIdRef.current;
      if (!cid) return;
      recordPlayProgress(cid, t, 0, isPlayingRef.current);
    },
    [timeStore, recordPlayProgress]
  );

  const handleEngineDurationChange = useCallback(
    (d: number) => {
      timeStore.setDuration(d);
      const cid = currentTrackIdRef.current;
      if (cid && d > 0) {
        setTracks((prev) =>
          prev.map((t) =>
            t.id === cid && (!t.duration || Math.abs(t.duration - d) > 1)
              ? { ...t, duration: d }
              : t
          )
        );
      }
    },
    [timeStore]
  );

  const { audioRef, analyserRef, ensureAudioGraph, loadAndPlay, play, pause, seek, unload } =
    useAudioEngine({
      equalizer,
      volume,
      isMuted,
      timeUpdateMinIntervalMs: perfConfig.timeUpdateMinIntervalMs,
      onEnded: () => handleTrackEndedRef.current(),
      onTimeUpdate: handleEngineTimeUpdate,
      onDurationChange: handleEngineDurationChange,
    });

  const handleSeek = useCallback(
    (t: number) => {
      playSessionRef.current = markSessionSeek(playSessionRef.current, t);
      if (nativePlaybackActiveRef.current) void nativeMediaPlayback.seekTo(t).catch(() => {});
      else seek(t);
    },
    [seek]
  );

  // Load & play a real imported local audio track from IndexedDB
  const startTrack = useCallback(
    async (
      trackId: string,
      customQueue?: string[],
      autoplay = true,
      context?: { label: string; name: string }
    ) => {
      const target = tracks.find((t) => t.id === trackId);
      if (!target) return;

      const seq = ++trackLoadSeqRef.current;

      if (customQueue && customQueue.length > 0) {
        setQueueIds(customQueue);
      } else if (!queueIds.includes(trackId)) {
        setQueueIds((prev) => [...prev, trackId]);
      }

      if (context) {
        setPlaybackContext(context);
      } else {
        setPlaybackContext({
          label: 'PLAYING FROM LOCAL LIBRARY',
          name: target.album || target.folder || 'Imported Music',
        });
      }

      setCurrentTrackId(trackId);
      playSessionRef.current = createPlaySession(trackId, 0);
      timeStore.reset(target.duration || 0);

      // Android MediaStore/SAF tracks play through Media3 so playback survives app backgrounding.
      if (isNativeMediaPlaybackAvailable() && target.nativeUri) {
        try {
          const requestedIds = customQueue?.length ? customQueue : queueIds;
          const ids = requestedIds.includes(trackId) ? requestedIds : [...requestedIds, trackId];
          const nativeTracks = ids
            .map((id) => tracks.find((item) => item.id === id))
            .filter((item): item is AudioTrack => Boolean(item?.nativeUri));
          const windowed = buildWindowedNativeQueue(nativeTracks, trackId);
          if (windowed.startIndex < 0 || windowed.items.length === 0) {
            throw new Error('Selected track is not available to Android media playback.');
          }

          // Stop Web Audio completely so Web Audio and Media3 never play simultaneously.
          unload();
          if (objectUrlRef.current) {
            URL.revokeObjectURL(objectUrlRef.current);
            objectUrlRef.current = null;
          }
          clearMediaSession();

          if (autoplay && !notificationPermRequestedRef.current) {
            notificationPermRequestedRef.current = true;
            void nativeMediaPlayback.requestNotificationPermission().catch(() => {});
          }

          nativePlaybackActiveRef.current = true;
          await nativeMediaPlayback.setQueue(
            windowed.items.map((item) => {
              const artwork = resolveNativeArtworkPayload(item, item.id === trackId);
              return {
                id: item.id,
                uri: item.nativeUri!,
                title: item.title,
                artist: item.artist || 'Unknown artist',
                album: item.album || 'Unknown album',
                ...artwork,
              };
            }),
            windowed.startIndex,
            autoplay,
            { repeatMode: repeat, shuffle }
          );
          if (seq !== trackLoadSeqRef.current) return;
          setIsPlaying(autoplay);
          if (autoplay) {
            const now = Date.now();
            setTracks((prev) => prev.map((item) =>
              item.id === trackId ? { ...item, lastPlayedAt: now, missingFile: false } : item
            ));
            setHistory((prev) => [{ trackId, playedAt: now }, ...prev.slice(0, 79)]);
          }
          return;
        } catch (error) {
          nativePlaybackActiveRef.current = false;
          // Do not mark MediaStore-only tracks as missing on a transient native playback error.
          if (!target.blobStored) {
            setIsPlaying(false);
            showToast(
              error instanceof Error
                ? error.message
                : 'Native playback could not start for this device track.'
            );
            return;
          }
          showToast(error instanceof Error ? error.message : 'Native playback failed. Trying regular playback.');
        }
      }

      if (nativePlaybackActiveRef.current) {
        void nativeMediaPlayback.pause().catch(() => {});
        nativePlaybackActiveRef.current = false;
      }
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }

      const blob = await getMediaBlob(target.id);
      if (seq !== trackLoadSeqRef.current) return;
      if (!blob) {
        setIsPlaying(false);
        setTracks((prev) =>
          prev.map((t) => (t.id === trackId ? { ...t, missingFile: true } : t))
        );
        showToast(`"${target.title}" is missing from local storage. Re-import the file.`);
        return;
      }

      const url = URL.createObjectURL(blob);
      if (seq !== trackLoadSeqRef.current) {
        URL.revokeObjectURL(url);
        return;
      }
      objectUrlRef.current = url;
      const started = await loadAndPlay(url, autoplay);
      if (seq !== trackLoadSeqRef.current) return;

      if (autoplay && !started) {
        setIsPlaying(false);
        showToast(`Could not play "${target.title}". Format may be unsupported by this browser.`);
        return;
      }

      setIsPlaying(autoplay && started);

      if (autoplay) {
        const now = Date.now();
        // Do NOT increment playCount immediately on play; play count only increments
        // after qualifying listening time (>= 30s or >= 50% for tracks shorter than 60s).
        setTracks((prev) =>
          prev.map((t) =>
            t.id === trackId ? { ...t, lastPlayedAt: now, missingFile: false } : t
          )
        );
        setHistory((prev) => [{ trackId, playedAt: now }, ...prev.slice(0, 79)]);
      }
    },
    [tracks, queueIds, loadAndPlay, unload, repeat, shuffle, showToast, timeStore]
  );

  const handleTogglePlay = useCallback(async () => {
    if (!currentTrack) {
      if (tracks[0]) await startTrack(tracks[0].id, tracks.map((t) => t.id), true);
      return;
    }
    if (isPlaying) {
      if (nativePlaybackActiveRef.current) void nativeMediaPlayback.pause().catch(() => {});
      else pause();
      setIsPlaying(false);
    } else if (nativePlaybackActiveRef.current) {
      try {
        await nativeMediaPlayback.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    } else if (!objectUrlRef.current) {
      await startTrack(currentTrack.id, queueIds, true);
    } else {
      const ok = await play();
      if (!ok) {
        showToast('Playback could not resume. Check that the audio file is still available.');
      }
      setIsPlaying(ok);
    }
  }, [currentTrack, tracks, isPlaying, pause, play, startTrack, queueIds, showToast]);

  const handleNext = useCallback(() => {
    if (queueIds.length === 0) return;
    const nextIdx = getNextQueueIndex(
      Math.max(0, currentQueueIndex),
      queueIds.length,
      repeat,
      shuffle
    );
    if (nextIdx >= 0 && queueIds[nextIdx]) {
      void startTrack(queueIds[nextIdx], queueIds, true);
    } else {
      if (nativePlaybackActiveRef.current) void nativeMediaPlayback.pause().catch(() => {});
      else pause();
      setIsPlaying(false);
    }
  }, [queueIds, currentQueueIndex, repeat, shuffle, startTrack, pause]);

  const handlePrevious = useCallback(() => {
    if (timeStore.getSnapshot().currentTime > 3) {
      handleSeek(0);
      return;
    }
    if (queueIds.length === 0) return;
    const prevIdx = getPreviousQueueIndex(Math.max(0, currentQueueIndex), queueIds.length, repeat);
    if (prevIdx >= 0 && queueIds[prevIdx]) {
      void startTrack(queueIds[prevIdx], queueIds, true);
    }
  }, [timeStore, handleSeek, queueIds, currentQueueIndex, repeat, startTrack]);

  useEffect(() => {
    handleTrackEndedRef.current = () => {
      if (repeat === 'one' && currentTrackId) {
        playSessionRef.current = createPlaySession(currentTrackId, 0);
        handleSeek(0);
        void play();
      } else {
        handleNext();
      }
    };
  }, [repeat, currentTrackId, handleSeek, play, handleNext]);

  // Sync repeat and shuffle preferences to native Media3 while native playback is active.
  useEffect(() => {
    if (!isNativeMediaPlaybackAvailable() || !nativePlaybackActiveRef.current) return;
    void nativeMediaPlayback.setRepeatMode(repeat).catch(() => {});
  }, [repeat]);

  useEffect(() => {
    if (!isNativeMediaPlaybackAvailable() || !nativePlaybackActiveRef.current) return;
    void nativeMediaPlayback.setShuffleMode(shuffle).catch(() => {});
  }, [shuffle]);

  // Mirror Media3 position, play-count qualification, and remote lock-screen/AirPods track changes.
  useEffect(() => {
    if (!isNativeMediaPlaybackAvailable()) return;
    const timer = window.setInterval(() => {
      if (!nativePlaybackActiveRef.current) return;
      void nativeMediaPlayback.getState().then((state) => {
        if (!state.available) return;
        const posSec = state.positionMs / 1000;
        const durSec = state.durationMs > 0 ? state.durationMs / 1000 : 0;

        let activeTrackId = currentTrackIdRef.current;
        const nativeTrack = tracksRef.current.find((item) => item.id === state.mediaId);
        if (nativeTrack && nativeTrack.id !== currentTrackIdRef.current) {
          activeTrackId = nativeTrack.id;
          currentTrackIdRef.current = nativeTrack.id;
          setCurrentTrackId(nativeTrack.id);
          playSessionRef.current = createPlaySession(nativeTrack.id, posSec);
          if (state.isPlaying) {
            const now = Date.now();
            setTracks((prev) =>
              prev.map((item) =>
                item.id === nativeTrack.id ? { ...item, lastPlayedAt: now, missingFile: false } : item
              )
            );
            setHistory((prev) => [{ trackId: nativeTrack.id, playedAt: now }, ...prev.slice(0, 79)]);
          }
        }

        if (durSec > 0) timeStore.setDuration(durSec);
        timeStore.setTime(posSec);
        setIsPlaying(state.isPlaying);

        if (activeTrackId) {
          recordPlayProgress(activeTrackId, posSec, durSec, state.isPlaying);
        }
      }).catch(() => {});
    }, 500);
    return () => window.clearInterval(timer);
  }, [timeStore, recordPlayProgress]);

  // Web Media Session API sync — suppressed while native Android Media3 MediaSessionService is active
  // to prevent conflicting Bluetooth/AirPods and lock-screen event handling.
  useEffect(() => {
    if (!shouldUseWebMediaSession(isNativeMediaPlaybackAvailable(), nativePlaybackActiveRef.current)) {
      clearMediaSession();
      return;
    }
    updateMediaSessionMetadata(currentTrack);
  }, [currentTrack, isPlaying]);

  useEffect(() => {
    if (!shouldUseWebMediaSession(isNativeMediaPlaybackAvailable(), nativePlaybackActiveRef.current)) {
      return;
    }
    updateMediaSessionPlaybackState(isPlaying);
  }, [isPlaying]);

  useEffect(() => {
    if (!shouldUseWebMediaSession(isNativeMediaPlaybackAvailable(), nativePlaybackActiveRef.current)) {
      clearMediaSession();
      return;
    }
    bindMediaSessionHandlers({
      onPlay: () => {
        void handleTogglePlay();
      },
      onPause: () => {
        if (nativePlaybackActiveRef.current) void nativeMediaPlayback.pause().catch(() => {});
        else pause();
        setIsPlaying(false);
      },
      onNext: handleNext,
      onPrevious: handlePrevious,
      onSeekTo: handleSeek,
    });
  }, [handleTogglePlay, pause, handleNext, handlePrevious, handleSeek, currentTrackId]);

  // Sleep timer countdown
  useEffect(() => {
    if (sleepRemainingSec === null) return;
    if (sleepRemainingSec <= 0) {
      if (nativePlaybackActiveRef.current) void nativeMediaPlayback.pause().catch(() => {});
      else pause();
      setIsPlaying(false);
      setSleepRemainingSec(null);
      showToast('Sleep timer ended — playback paused.');
      return;
    }
    const id = window.setTimeout(() => {
      setSleepRemainingSec((s) => (s !== null ? s - 1 : null));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [sleepRemainingSec, pause, showToast]);

  // Cleanup object URL on unmount
  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  // Import real local audio/video files, extract embedded metadata + artwork, and store Blobs in IndexedDB.
  // Filename is always the default display title; ID3 title is stored separately.
  // Re-importing a renamed/existing file updates the record in place without duplicates.
  const ingestFiles = useCallback(
    async (items: ScannedFile[]) => {
      let audioAdded = 0;
      let audioUpdated = 0;
      let videoAdded = 0;
      let videoUpdated = 0;
      const newTracks: AudioTrack[] = [];
      const updatedTracksMap = new Map<string, AudioTrack>();
      const newVideos: VideoItem[] = [];
      const updatedVideosMap = new Map<string, VideoItem>();
      const titleMode = playerSettings.titleDisplayMode;
      const workingPool: AudioTrack[] = [...tracks];
      const workingVideos: VideoItem[] = [...videos];

      for (const { file, folder, nativeUri } of items) {
        if (isSupportedAudioFile(file)) {
          const [dur, meta, fingerprint] = await Promise.all([
            readAudioDuration(file),
            extractAudioMetadata(file, file.name),
            computeAudioFingerprint(file),
          ]);
          const displayFileName = extractFileNameTitle(file.name);
          const id3Title = meta.title?.trim() || undefined;
          const existing = findExistingTrackMatch(workingPool, {
            fileName: file.name,
            sizeBytes: file.size,
            fingerprint,
            id3Title,
          });

          if (existing) {
            await saveMediaBlob(existing.id, file);
            const wasRenamed = existing.fileName !== file.name;
            const nextTrackBase: AudioTrack = {
              ...existing,
              fileName: file.name,
              displayFileName,
              id3Title: id3Title ?? existing.id3Title,
              // Reset custom title if the file itself was renamed on disk so the new filename displays
              customTitle: wasRenamed ? undefined : existing.customTitle,
              artist: meta.artist || existing.artist || 'Local Artist',
              album: meta.album || existing.album || folder || 'Local Album',
              genre: meta.genre || existing.genre || 'Local Audio',
              year: meta.year ?? existing.year,
              duration: dur || existing.duration || 0,
              folder: folder || existing.folder || 'Local Device',
              mimeType: file.type || existing.mimeType || 'audio/mpeg',
              format: detectAudioFormat(file.name, file.type),
              sizeBytes: file.size,
              artworkUrl: meta.artworkDataUrl ?? existing.artworkUrl,
              lyrics: meta.lyrics ?? existing.lyrics,
              fingerprint,
              blobStored: true,
              missingFile: false,
              nativeUri: nativeUri ?? existing.nativeUri,
              source: nativeUri ? 'saf' : (existing.source ?? 'blob'),
            };
            const mergedTrack: AudioTrack = {
              ...nextTrackBase,
              title: resolveTrackTitle(nextTrackBase, titleMode),
            };
            updatedTracksMap.set(existing.id, mergedTrack);
            const poolIdx = workingPool.findIndex((t) => t.id === existing.id);
            if (poolIdx !== -1) workingPool[poolIdx] = mergedTrack;
            audioUpdated += 1;
          } else {
            const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            await saveMediaBlob(id, file);
            const createdBase: AudioTrack = {
              id,
              title: displayFileName,
              fileName: file.name,
              displayFileName,
              id3Title,
              artist: meta.artist || 'Local Artist',
              album: meta.album || folder || 'Local Album',
              genre: meta.genre || 'Local Audio',
              year: meta.year,
              duration: dur || 0,
              folder: folder || 'Local Device',
              mimeType: file.type || 'audio/mpeg',
              format: detectAudioFormat(file.name, file.type),
              sizeBytes: file.size,
              artworkUrl: meta.artworkDataUrl,
              lyrics: meta.lyrics,
              fingerprint,
              favorite: false,
              playCount: 0,
              addedAt: Date.now(),
              blobStored: true,
              missingFile: false,
              nativeUri,
              source: nativeUri ? 'saf' : 'blob',
            };
            const created: AudioTrack = {
              ...createdBase,
              title: resolveTrackTitle(createdBase, titleMode),
            };
            newTracks.push(created);
            workingPool.unshift(created);
            audioAdded += 1;
          }
        } else if (isSupportedVideoFile(file)) {
          const [fingerprint, vMeta] = await Promise.all([
            computeAudioFingerprint(file),
            readVideoMetadataAndThumbnail(file, {
              captureThumbnail: perfConfig.extractVideoThumbnails,
              maxWidth: perfConfig.thumbnailMaxWidth,
              quality: perfConfig.thumbnailQuality,
            }),
          ]);
          const existingVideo = findExistingVideoMatch(workingVideos, {
            fileName: file.name,
            sizeBytes: file.size,
            fingerprint,
          });
          if (existingVideo) {
            await saveMediaBlob(existingVideo.id, file);
            const mergedVideo: VideoItem = {
              ...existingVideo,
              title: extractFileNameTitle(file.name),
              fileName: file.name,
              folder: folder || existingVideo.folder || 'Local Videos',
              mimeType: file.type || existingVideo.mimeType || 'video/mp4',
              format: detectVideoFormat(file.name, file.type),
              sizeBytes: file.size,
              duration: vMeta.duration || existingVideo.duration || 0,
              width: vMeta.width || existingVideo.width,
              height: vMeta.height || existingVideo.height,
              posterUrl: vMeta.posterUrl ?? existingVideo.posterUrl,
              fingerprint,
              blobStored: true,
              missingFile: false,
              nativeUri: nativeUri ?? existingVideo.nativeUri,
              source: nativeUri ? 'saf' : (existingVideo.source ?? 'blob'),
            };
            updatedVideosMap.set(existingVideo.id, mergedVideo);
            const vIdx = workingVideos.findIndex((v) => v.id === existingVideo.id);
            if (vIdx !== -1) workingVideos[vIdx] = mergedVideo;
            videoUpdated += 1;
          } else {
            const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            await saveMediaBlob(id, file);
            const createdVideo: VideoItem = {
              id,
              title: extractFileNameTitle(file.name),
              folder: folder || 'Local Videos',
              fileName: file.name,
              fingerprint,
              mimeType: file.type || 'video/mp4',
              format: detectVideoFormat(file.name, file.type),
              sizeBytes: file.size,
              duration: vMeta.duration || 0,
              width: vMeta.width || undefined,
              height: vMeta.height || undefined,
              posterUrl: vMeta.posterUrl,
              lastPosition: 0,
              addedAt: Date.now(),
              favorite: false,
              playCount: 0,
              subtitleOffset: 0,
              blobStored: true,
              missingFile: false,
              nativeUri,
              source: nativeUri ? 'saf' : 'blob',
            };
            newVideos.push(createdVideo);
            workingVideos.unshift(createdVideo);
            videoAdded += 1;
          }
        }
        // Yield back to browser so UI stays responsive during large folder scans
        await yieldToMain();
      }

      if (newTracks.length > 0 || updatedTracksMap.size > 0) {
        setTracks((prev) => {
          const mapped = prev.map((t) => updatedTracksMap.get(t.id) ?? t);
          return newTracks.length > 0 ? [...newTracks, ...mapped] : mapped;
        });
        if (newTracks.length > 0) {
          setQueueIds((prev) => [...newTracks.map((t) => t.id), ...prev]);
          if (!currentTrackId) {
            setCurrentTrackId(newTracks[0].id);
            timeStore.reset(newTracks[0].duration || 0);
          }
        }
      }
      if (newVideos.length > 0 || updatedVideosMap.size > 0) {
        setVideos((prev) => {
          const mapped = prev.map((v) => updatedVideosMap.get(v.id) ?? v);
          return newVideos.length > 0 ? [...newVideos, ...mapped] : mapped;
        });
        if (newVideos.length > 0) {
          setVideoQueueIds((prev) => [...newVideos.map((v) => v.id), ...prev]);
        }
      }

      await flushPendingMetaSaves();

      if (audioAdded > 0 || audioUpdated > 0 || videoAdded > 0 || videoUpdated > 0) {
        const parts: string[] = [];
        if (audioAdded > 0) parts.push(`imported ${audioAdded} audio file${audioAdded === 1 ? '' : 's'}`);
        if (audioUpdated > 0) parts.push(`updated ${audioUpdated} existing track${audioUpdated === 1 ? '' : 's'}`);
        if (videoAdded > 0) parts.push(`imported ${videoAdded} video file${videoAdded === 1 ? '' : 's'}`);
        if (videoUpdated > 0) parts.push(`updated ${videoUpdated} existing video${videoUpdated === 1 ? '' : 's'}`);
        const msg = parts.join(', ');
        showToast(`${msg.charAt(0).toUpperCase() + msg.slice(1)}.`);
      } else {
        showToast('No supported audio or video files were selected.');
      }
    },
    [
      showToast,
      currentTrackId,
      tracks,
      videos,
      playerSettings.titleDisplayMode,
      perfConfig.extractVideoThumbnails,
      perfConfig.thumbnailMaxWidth,
      perfConfig.thumbnailQuality,
      timeStore,
    ]
  );

  const handleScanFolder = useCallback(async () => {
    const picked = await scanFolderWithPicker();
    if (picked) {
      await ingestFiles(picked);
      return;
    }
    folderInputRef.current?.click();
  }, [ingestFiles]);

  const runMediaStoreScan = useCallback(
    async ({ manual = false }: { manual?: boolean } = {}) => {
      if (mediaScanInFlightRef.current) return;
      mediaScanInFlightRef.current = true;
      setIsScanningMedia(true);

      try {
        const { scanMediaStoreIndex } = await import('./platform/nativeFolderScanner');
        const scanResult = await scanMediaStoreIndex();
        if (scanResult === null) {
          if (manual) {
            showToast('Device MediaStore scan runs on Android. Use Import Folder or Files on web.');
          }
          return;
        }
        if (scanResult.cancelled) return;
        if (scanResult.permissionDenied) {
          showToast('Media permission denied. Existing library items were preserved.');
          return;
        }

        const audioDiff = diffMediaStoreAudio(
          tracksRef.current,
          scanResult.files,
          playerSettingsRef.current.titleDisplayMode,
          { allowRemovals: scanResult.audioGranted }
        );
        const videoDiff = diffMediaStoreVideos(
          videosRef.current,
          scanResult.files,
          { allowRemovals: scanResult.videoGranted }
        );

        if (audioDiff.changed) {
          const prevIds = new Set(tracksRef.current.map((t) => t.id));
          const addedAudioIds = audioDiff.nextItems
            .filter((t) => !prevIds.has(t.id))
            .map((t) => t.id);

          setTracks(audioDiff.nextItems);
          if (addedAudioIds.length > 0) {
            setQueueIds((prev) => [...addedAudioIds, ...prev.filter((id) => !addedAudioIds.includes(id))]);
            if (!currentTrackIdRef.current) {
              const firstAdded = audioDiff.nextItems.find((t) => t.id === addedAudioIds[0]);
              if (firstAdded) {
                setCurrentTrackId(firstAdded.id);
                timeStore.reset(firstAdded.duration || 0);
              }
            }
          }
        }

        if (videoDiff.changed) {
          const prevIds = new Set(videosRef.current.map((v) => v.id));
          const addedVideoIds = videoDiff.nextItems
            .filter((v) => !prevIds.has(v.id))
            .map((v) => v.id);

          setVideos(videoDiff.nextItems);
          if (addedVideoIds.length > 0) {
            setVideoQueueIds((prev) => [...addedVideoIds, ...prev.filter((id) => !addedVideoIds.includes(id))]);
          }
        }

        const scanAt = Date.now();
        setLastMediaScanAt(scanAt);
        scheduleMetaSave(IDB_LAST_SCAN, scanAt, 100);

        const totalAdded = audioDiff.added + videoDiff.added;
        const totalUpdated = audioDiff.updated + videoDiff.updated;
        const totalRemoved = audioDiff.removed + videoDiff.removed;

        if (totalAdded > 0 || totalUpdated > 0 || totalRemoved > 0) {
          const parts: string[] = [];
          if (totalAdded > 0) parts.push(`${totalAdded} new`);
          if (totalUpdated > 0) parts.push(`${totalUpdated} updated`);
          if (totalRemoved > 0) parts.push(`${totalRemoved} missing`);
          showToast(`Media scan complete: ${parts.join(', ')}.`);
        } else if (manual) {
          showToast('Library is up to date.');
        }
      } catch (error) {
        console.warn('[VYBE] MediaStore scan was not completed:', error);
        if (manual) {
          showToast('Could not scan device media. Please check storage permissions.');
        }
      } finally {
        mediaScanInFlightRef.current = false;
        setIsScanningMedia(false);
      }
    },
    [showToast, timeStore]
  );

  const handleRescanMediaStore = useCallback(() => {
    void runMediaStoreScan({ manual: true });
  }, [runMediaStoreScan]);

  // First Android launch scans automatically if library is empty and never scanned before.
  // Subsequent launches only scan when the user enables autoScanOnStart.
  useEffect(() => {
    if (!hydrated || autoMediaScanStartedRef.current) return;
    autoMediaScanStartedRef.current = true;

    const isEmptyLibrary = tracksRef.current.length === 0 && videosRef.current.length === 0;
    const isFirstLaunch = lastMediaScanAt === null && isEmptyLibrary;
    const autoScanAllowed =
      playerSettingsRef.current.autoScanOnStart &&
      (lastMediaScanAt === null || Date.now() - lastMediaScanAt > 60_000);

    if (isFirstLaunch || autoScanAllowed) {
      void runMediaStoreScan({ manual: false });
    }
  }, [hydrated, lastMediaScanAt, runMediaStoreScan]);

  // Memoized actions so React.memo views avoid unnecessary re-renders
  const handleToggleFavorite = useCallback((trackId: string) => {
    setTracks((prev) =>
      prev.map((t) => (t.id === trackId ? { ...t, favorite: !t.favorite } : t))
    );
  }, []);

  const handleAddToQueue = useCallback(
    (trackId: string) => {
      setQueueIds((prev) => [...prev, trackId]);
      const t = tracks.find((x) => x.id === trackId);
      if (t) showToast(`Added "${t.title}" to queue.`);
    },
    [tracks, showToast]
  );

  const handleAddToPlaylist = useCallback(
    (trackId: string, playlistId: string) => {
      setPlaylists((prev) =>
        prev.map((p) => {
          if (p.id !== playlistId) return p;
          if (p.trackIds.includes(trackId)) return p;
          return { ...p, trackIds: [...p.trackIds, trackId], updatedAt: Date.now() };
        })
      );
      const pl = playlists.find((p) => p.id === playlistId);
      if (pl) showToast(`Added to "${pl.name}".`);
    },
    [playlists, showToast]
  );

  const handleCreatePlaylist = useCallback(
    (name: string, description: string) => {
      const pl: Playlist = {
        id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        description,
        trackIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setPlaylists((prev) => [pl, ...prev]);
      showToast(`Created playlist "${name}".`);
    },
    [showToast]
  );

  const handleRenamePlaylist = useCallback(
    (id: string, name: string) => {
      setPlaylists((prev) =>
        prev.map((p) => (p.id === id ? { ...p, name, updatedAt: Date.now() } : p))
      );
      showToast(`Renamed playlist to "${name}".`);
    },
    [showToast]
  );

  const handleDeletePlaylist = useCallback(
    (id: string) => {
      setPlaylists((prev) => prev.filter((p) => p.id !== id));
      showToast('Playlist deleted.');
    },
    [showToast]
  );

  const handleRemoveTrackFromPlaylist = useCallback((playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((p) =>
        p.id === playlistId
          ? { ...p, trackIds: p.trackIds.filter((id) => id !== trackId), updatedAt: Date.now() }
          : p
      )
    );
  }, []);

  const handleImportPlaylistText = useCallback(
    (content: string, fallbackName: string): boolean => {
      const imported = importPlaylistFromText(content, tracks, fallbackName);
      if (!imported) return false;
      setPlaylists((prev) => [imported, ...prev]);
      return true;
    },
    [tracks]
  );

  const handleSaveMetadata = useCallback(
    (trackId: string, updated: Partial<AudioTrack>) => {
      setTracks((prev) =>
        prev.map((t) => {
          if (t.id !== trackId) return t;
          const merged = { ...t, ...updated };
          return {
            ...merged,
            title: resolveTrackTitle(merged, playerSettings.titleDisplayMode),
          };
        })
      );
      showToast('Track details saved locally.');
    },
    [playerSettings.titleDisplayMode, showToast]
  );

  const handleDeleteTrack = useCallback(
    async (trackId: string) => {
      await deleteMediaBlob(trackId);
      setTracks((prev) => prev.filter((t) => t.id !== trackId));
      setQueueIds((prev) => prev.filter((id) => id !== trackId));
      setPlaylists((prev) =>
        prev.map((p) => ({ ...p, trackIds: p.trackIds.filter((id) => id !== trackId) }))
      );
      setHistory((prev) => prev.filter((h) => h.trackId !== trackId));
      if (currentTrackId === trackId) {
        trackLoadSeqRef.current += 1;
        if (nativePlaybackActiveRef.current) {
          void nativeMediaPlayback.stop().catch(() => {});
          nativePlaybackActiveRef.current = false;
        }
        unload();
        setIsPlaying(false);
        if (objectUrlRef.current) {
          URL.revokeObjectURL(objectUrlRef.current);
          objectUrlRef.current = null;
        }
        setCurrentTrackId(null);
        timeStore.reset(0);
        setNowPlayingOpen(false);
      }
      showToast('Track removed from local library.');
    },
    [currentTrackId, unload, timeStore, showToast]
  );

  const openVideo = useCallback(
    (videoId: string, customQueue?: string[]) => {
      if (nativePlaybackActiveRef.current) {
        void nativeMediaPlayback.pause().catch(() => {});
      }
      pause();
      setIsPlaying(false);
      if (customQueue && customQueue.length > 0) {
        setVideoQueueIds(customQueue);
      } else if (!videoQueueIds.includes(videoId)) {
        setVideoQueueIds(videos.map((v) => v.id));
      }
      const now = Date.now();
      setVideos((prev) =>
        prev.map((v) =>
          v.id === videoId
            ? { ...v, lastPlayedAt: now, playCount: (v.playCount ?? 0) + 1 }
            : v
        )
      );
      setVideoHistory((prev) => [
        { videoId, playedAt: now },
        ...prev.filter((h) => h.videoId !== videoId).slice(0, 79),
      ]);
      setActiveVideoId(videoId);
    },
    [pause, videoQueueIds, videos]
  );

  const handleToggleVideoFavorite = useCallback((videoId: string) => {
    setVideos((prev) =>
      prev.map((v) => (v.id === videoId ? { ...v, favorite: !v.favorite } : v))
    );
  }, []);

  const handleCreateVideoPlaylist = useCallback(
    (name: string, description: string) => {
      const pl: VideoPlaylist = {
        id: `vpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        description,
        videoIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setVideoPlaylists((prev) => [pl, ...prev]);
      showToast(`Created video playlist "${name}".`);
    },
    [showToast]
  );

  const handleRenameVideoPlaylist = useCallback(
    (id: string, name: string) => {
      setVideoPlaylists((prev) =>
        prev.map((p) => (p.id === id ? { ...p, name, updatedAt: Date.now() } : p))
      );
      showToast(`Renamed video playlist to "${name}".`);
    },
    [showToast]
  );

  const handleDeleteVideoPlaylist = useCallback(
    (id: string) => {
      setVideoPlaylists((prev) => prev.filter((p) => p.id !== id));
      showToast('Video playlist deleted.');
    },
    [showToast]
  );

  const handleAddVideoToPlaylist = useCallback(
    (videoId: string, playlistId: string) => {
      setVideoPlaylists((prev) =>
        prev.map((p) => {
          if (p.id !== playlistId || p.videoIds.includes(videoId)) return p;
          return { ...p, videoIds: [...p.videoIds, videoId], updatedAt: Date.now() };
        })
      );
      const pl = videoPlaylists.find((p) => p.id === playlistId);
      if (pl) showToast(`Added video to "${pl.name}".`);
    },
    [videoPlaylists, showToast]
  );

  const handleRemoveVideoFromPlaylist = useCallback((playlistId: string, videoId: string) => {
    setVideoPlaylists((prev) =>
      prev.map((p) =>
        p.id === playlistId
          ? { ...p, videoIds: p.videoIds.filter((id) => id !== videoId), updatedAt: Date.now() }
          : p
      )
    );
  }, []);

  const handleReorderVideoPlaylist = useCallback((playlistId: string, fromIdx: number, toIdx: number) => {
    setVideoPlaylists((prev) =>
      prev.map((p) =>
        p.id === playlistId
          ? { ...p, videoIds: reorderIds(p.videoIds, fromIdx, toIdx), updatedAt: Date.now() }
          : p
      )
    );
  }, []);

  const handleUpdateVideoPosition = useCallback((vid: string, pos: number) => {
    setVideos((prev) =>
      prev.map((v) =>
        v.id === vid && Math.abs(v.lastPosition - pos) > 0.25 ? { ...v, lastPosition: pos } : v
      )
    );
  }, []);

  const handleUpdateVideoSubtitle = useCallback(
    (vid: string, subtitleText: string, subtitleName: string) => {
      setVideos((prev) =>
        prev.map((v) => (v.id === vid ? { ...v, subtitleText, subtitleName } : v))
      );
    },
    []
  );

  const handleUpdateVideoSubtitleOffset = useCallback((vid: string, subtitleOffset: number) => {
    setVideos((prev) =>
      prev.map((v) => (v.id === vid ? { ...v, subtitleOffset } : v))
    );
  }, []);

  const handleDeleteVideo = async (videoId: string) => {
    await deleteMediaBlob(videoId);
    setVideos((prev) => prev.filter((v) => v.id !== videoId));
    setVideoQueueIds((prev) => prev.filter((id) => id !== videoId));
    setVideoPlaylists((prev) =>
      prev.map((p) => ({ ...p, videoIds: p.videoIds.filter((id) => id !== videoId) }))
    );
    setVideoHistory((prev) => prev.filter((h) => h.videoId !== videoId));
    if (activeVideoId === videoId) setActiveVideoId(null);
    showToast('Video removed from local library.');
  };

  const handleExportBackup = () => {
    const payload = createBackupPayload(theme, playerSettings, equalizer, playlists);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vybe-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportBackupText = (raw: string): boolean => {
    const payload = validateBackupPayload(raw);
    if (!payload) return false;
    setTheme(payload.theme);
    setPlayerSettings(payload.player);
    setEqualizer(payload.equalizer);
    if (payload.playlists.length > 0) {
      setPlaylists(payload.playlists);
    }
    return true;
  };

  const handleResetLibrary = useCallback(async () => {
    trackLoadSeqRef.current += 1;
    if (isNativeMediaPlaybackAvailable()) {
      void nativeMediaPlayback.stop().catch(() => {});
    }
    nativePlaybackActiveRef.current = false;
    await clearAllStorage();
    unload();
    setIsPlaying(false);
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setTracks([]);
    setVideos([]);
    setVideoPlaylists([]);
    setVideoHistory([]);
    setVideoQueueIds([]);
    setVideoSettings(DEFAULT_VIDEO_SETTINGS);
    setPlaylists([]);
    setHistory([]);
    setQueueIds([]);
    setCurrentTrackId(null);
    timeStore.reset(0);
    setTheme(DEFAULT_THEME_SETTINGS);
    setPlayerSettings(DEFAULT_PLAYER_SETTINGS);
    setEqualizer(DEFAULT_EQUALIZER_SETTINGS);
    setVolume(0.82);
    setLastMediaScanAt(null);
    autoMediaScanStartedRef.current = true;
    try {
      localStorage.removeItem(LS_THEME);
      localStorage.removeItem(LS_PERF);
      for (const key of LEGACY_KEYS) localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }, [unload, timeStore]);

  const handleNavigate = useCallback((section: NavSection) => {
    setActiveSection(section);
    if (section !== 'playlists') setSelectedPlaylistId(null);
  }, []);

  const handleOpenAudioPicker = useCallback(() => audioInputRef.current?.click(), []);
  const handleOpenVideoPicker = useCallback(() => videoInputRef.current?.click(), []);
  const handlePlayTrackCb = useCallback(
    (id: string, q?: string[], context?: { label: string; name: string }) =>
      void startTrack(id, q, true, context),
    [startTrack]
  );
  const handleTogglePlayCb = useCallback(() => void handleTogglePlay(), [handleTogglePlay]);
  const handleDeleteTrackCb = useCallback((id: string) => void handleDeleteTrack(id), [handleDeleteTrack]);
  const handleDeleteVideoCb = useCallback((id: string) => void handleDeleteVideo(id), [handleDeleteVideo]);
  const handleScanFolderCb = useCallback(() => void handleScanFolder(), [handleScanFolder]);
  const handleOpenPlaylistCb = useCallback((pid: string) => {
    setSelectedPlaylistId(pid);
    setActiveSection('playlists');
  }, []);
  const handleGoToVideosCb = useCallback(() => {
    setLibraryTab('videos');
    setActiveSection('library');
  }, []);
  const handleVolumeChangeCb = useCallback(
    (v: number) => {
      setVolume(v);
      setIsMuted((prev) => (v > 0 && prev ? false : prev));
    },
    []
  );
  const handleToggleMuteCb = useCallback(() => setIsMuted((m) => !m), []);
  const handleOpenNowPlayingCb = useCallback(() => setNowPlayingOpen(true), []);
  const handleCloseNowPlayingCb = useCallback(() => setNowPlayingOpen(false), []);
  const handleSetSleepTimerCb = useCallback(
    (mins: number | null) => setSleepRemainingSec(mins === null ? null : mins * 60),
    []
  );
  const handleResetLibraryCb = useCallback(() => void handleResetLibrary(), [handleResetLibrary]);
  const handleUpdateLyricsCb = useCallback(
    (tid: string, lyrics: string) => handleSaveMetadata(tid, { lyrics }),
    [handleSaveMetadata]
  );

  const activeVideo = useMemo(
    () => videos.find((v) => v.id === activeVideoId) ?? null,
    [videos, activeVideoId]
  );

  const activeVideoQueue = useMemo(
    () =>
      videoQueueIds.length > 0
        ? videoQueueIds
            .map((id) => videos.find((v) => v.id === id))
            .filter((v): v is VideoItem => Boolean(v))
        : videos,
    [videoQueueIds, videos]
  );

  // Subtle ambient/custom background styling on main canvas (no background-attachment: fixed for smooth scroll!)
  const canvasBackgroundStyle = useMemo<React.CSSProperties>(() => {
    if (perfConfig.useSimpleBackground) return {};
    if (theme.backgroundStyle === 'custom-image' && theme.customBackgroundDataUrl) {
      return {
        backgroundImage: `linear-gradient(to bottom, ${theme.mode === 'light' ? 'rgba(244,245,247,0.88)' : 'rgba(0,0,0,0.8)'}, ${theme.mode === 'light' ? 'rgba(244,245,247,0.95)' : 'rgba(0,0,0,0.94)'}), url(${theme.customBackgroundDataUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };
    }
    if (theme.backgroundStyle === 'ambient-glow') {
      const accent =
        perfConfig.enableDynamicAccent && theme.dynamicArtworkColor && dynamicAccent
          ? dynamicAccent
          : theme.accentColor;
      return {
        backgroundImage: `radial-gradient(ellipse 70% 45% at 25% 0%, ${hexToRgba(accent, theme.mode === 'light' ? 0.1 : 0.12)}, transparent 65%)`,
      };
    }
    if (theme.backgroundStyle === 'subtle-grid') {
      const dot = theme.mode === 'light' ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.05)';
      return {
        backgroundImage: `radial-gradient(${dot} 1px, transparent 1px)`,
        backgroundSize: '26px 26px',
      };
    }
    return {};
  }, [theme, dynamicAccent, perfConfig.useSimpleBackground, perfConfig.enableDynamicAccent]);

  return (
    <div
      className="h-dvh w-full flex flex-col lg:flex-row overflow-hidden bg-[var(--vybe-bg)] text-[var(--vybe-text)]"
      data-active-section={activeSection}
      data-playing={isPlaying ? 'true' : 'false'}
      data-hydrated={hydrated ? 'true' : 'false'}
    >
      {/* Hidden local file & folder inputs */}
      <input
        ref={audioInputRef}
        data-testid="audio-file-input"
        type="file"
        accept="audio/*,.mp3,.wav,.flac,.aac,.m4a,.ogg,.opus"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []).map((file) => ({
            file,
            folder: 'Imported Music',
          }));
          if (files.length) void ingestFiles(files);
          e.target.value = '';
        }}
      />
      <input
        ref={videoInputRef}
        data-testid="video-file-input"
        type="file"
        accept="video/*,.mp4,.mkv,.avi,.mov,.webm,.m4v"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []).map((file) => ({
            file,
            folder: 'Imported Videos',
          }));
          if (files.length) void ingestFiles(files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory="true"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []).map((file) => {
            const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
            const parts = rel.split('/');
            const folder = parts.length > 1 ? parts.slice(0, -1).join(' / ') : 'Local Folder';
            return { file, folder };
          });
          if (files.length) void ingestFiles(files);
          e.target.value = '';
        }}
      />

      {/* Desktop Sidebar */}
      <DesktopSidebar
        activeSection={activeSection}
        onNavigate={handleNavigate}
        onImportAudio={handleOpenAudioPicker}
        onScanFolder={handleScanFolderCb}
        trackCount={tracks.length}
        playlistCount={playlists.length}
        videoCount={videos.length}
      />

      {/* Main Content + Persistent MiniPlayer Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 lg:h-full overflow-hidden">
        {/* Compact Mobile Top Brand Bar */}
        <div className="lg:hidden shrink-0 vybe-glass border-b vybe-border z-20 pt-safe px-safe">
          <div className="flex items-center justify-between px-4 h-12">
            <button
              type="button"
              onClick={() => handleNavigate('home')}
              className="focus-visible:outline-none"
              aria-label="VYBE Home"
            >
              <VybeLogo compact={false} />
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('settings')}
              className="text-xs font-medium text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] px-2.5 py-1.5"
            >
              {perfConfig.lowEndActive ? 'Lite' : 'Offline'}
            </button>
          </div>
        </div>

        {/* Scrollable View Stage */}
        <main
          ref={mainRef}
          className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-7 lg:px-10 pt-5 pb-6 lg:pb-10"
          style={canvasBackgroundStyle}
        >
          <div className="max-w-6xl mx-auto">
            {activeSection === 'home' && (
              <HomeView
                tracks={tracks}
                videos={videos}
                playlists={playlists}
                history={history}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                showFormat={playerSettings.showFormatBadge}
                enableHoverScale={perfConfig.enableHoverScale}
                showVideoThumbnails={perfConfig.showVideoThumbnails}
                onPlayTrack={handlePlayTrackCb}
                onOpenVideo={openVideo}
                onToggleFavorite={handleToggleFavorite}
                onAddToQueue={handleAddToQueue}
                onAddToPlaylist={handleAddToPlaylist}
                onEditMetadata={setEditingTrack}
                onDeleteTrack={handleDeleteTrackCb}
                onImportAudio={handleOpenAudioPicker}
                onScanFolder={handleScanFolderCb}
                onOpenPlaylist={handleOpenPlaylistCb}
                onGoToVideos={handleGoToVideosCb}
              />
            )}

            {activeSection === 'search' && (
              <SearchView
                tracks={tracks}
                videos={videos}
                playlists={playlists}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                showFormat={playerSettings.showFormatBadge}
                searchDebounceMs={perfConfig.searchDebounceMs}
                pageSize={perfConfig.pageSize}
                showVideoThumbnails={perfConfig.showVideoThumbnails}
                enableHoverScale={perfConfig.enableHoverScale}
                onPlayTrack={handlePlayTrackCb}
                onOpenVideo={openVideo}
                onToggleFavorite={handleToggleFavorite}
                onAddToQueue={handleAddToQueue}
                onAddToPlaylist={handleAddToPlaylist}
                onEditMetadata={setEditingTrack}
                onDeleteTrack={handleDeleteTrackCb}
              />
            )}

            {activeSection === 'library' && (
              <LibraryView
                tracks={tracks}
                videos={videos}
                videoPlaylists={videoPlaylists}
                videoHistory={videoHistory}
                playlists={playlists}
                activeTab={libraryTab}
                onTabChange={setLibraryTab}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                showFormat={playerSettings.showFormatBadge}
                pageSize={perfConfig.pageSize}
                searchDebounceMs={perfConfig.searchDebounceMs}
                showVideoThumbnails={perfConfig.showVideoThumbnails}
                enableHoverScale={perfConfig.enableHoverScale}
                onPlayTrack={handlePlayTrackCb}
                onOpenVideo={openVideo}
                onDeleteVideo={handleDeleteVideoCb}
                onToggleVideoFavorite={handleToggleVideoFavorite}
                onCreateVideoPlaylist={handleCreateVideoPlaylist}
                onRenameVideoPlaylist={handleRenameVideoPlaylist}
                onDeleteVideoPlaylist={handleDeleteVideoPlaylist}
                onAddVideoToPlaylist={handleAddVideoToPlaylist}
                onRemoveVideoFromPlaylist={handleRemoveVideoFromPlaylist}
                onReorderVideoPlaylist={handleReorderVideoPlaylist}
                onToggleFavorite={handleToggleFavorite}
                onAddToQueue={handleAddToQueue}
                onAddToPlaylist={handleAddToPlaylist}
                onEditMetadata={setEditingTrack}
                onDeleteTrack={handleDeleteTrackCb}
                onImportAudio={handleOpenAudioPicker}
                onImportVideo={handleOpenVideoPicker}
                onScanFolder={handleScanFolderCb}
              />
            )}

            {activeSection === 'playlists' && (
              <PlaylistsView
                tracks={tracks}
                playlists={playlists}
                selectedPlaylistId={selectedPlaylistId}
                onSelectPlaylist={setSelectedPlaylistId}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                showFormat={playerSettings.showFormatBadge}
                onCreatePlaylist={handleCreatePlaylist}
                onRenamePlaylist={handleRenamePlaylist}
                onDeletePlaylist={handleDeletePlaylist}
                onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
                onImportPlaylistText={handleImportPlaylistText}
                onPlayTrack={handlePlayTrackCb}
                onToggleFavorite={handleToggleFavorite}
                onAddToQueue={handleAddToQueue}
                onAddToPlaylist={handleAddToPlaylist}
                onEditMetadata={setEditingTrack}
                onDeleteTrack={handleDeleteTrackCb}
              />
            )}

            {activeSection === 'settings' && (
              <SettingsView
                theme={theme}
                player={playerSettings}
                equalizer={equalizer}
                sleepRemainingSec={sleepRemainingSec}
                onApplyTheme={setTheme}
                onUpdatePlayer={setPlayerSettings}
                onUpdateEqualizer={setEqualizer}
                onSetSleepTimer={handleSetSleepTimerCb}
                onExportBackup={handleExportBackup}
                onImportBackupText={handleImportBackupText}
                onResetLibrary={handleResetLibraryCb}
                onRescanMediaStore={handleRescanMediaStore}
                isScanningMedia={isScanningMedia}
                lastMediaScanAt={lastMediaScanAt}
              />
            )}
          </div>
        </main>

        {/* Persistent Mini-Player */}
        <MiniPlayer
          track={currentTrack}
          isPlaying={isPlaying}
          timeStore={timeStore}
          volume={volume}
          isMuted={isMuted}
          onTogglePlay={handleTogglePlayCb}
          onNext={handleNext}
          onPrevious={handlePrevious}
          onToggleFavorite={handleToggleFavorite}
          onSeek={handleSeek}
          onVolumeChange={handleVolumeChangeCb}
          onToggleMute={handleToggleMuteCb}
          onOpenNowPlaying={handleOpenNowPlayingCb}
        />
      </div>

      {/* Mobile Bottom Tab Bar */}
      <MobileBottomNav
        activeSection={activeSection}
        onNavigate={handleNavigate}
      />

      {/* Full-Screen Now Playing */}
      {nowPlayingOpen && currentTrack && (
        <NowPlayingModal
          track={currentTrack}
          contextLabel={playbackContext.label}
          contextName={playbackContext.name}
          queueTracks={queueTracks}
          currentQueueIndex={currentQueueIndex}
          isPlaying={isPlaying}
          timeStore={timeStore}
          volume={volume}
          isMuted={isMuted}
          shuffle={shuffle}
          repeat={repeat}
          layoutStyle={playerSettings.layoutStyle}
          visualizerStyle={playerSettings.visualizerStyle}
          enableVisualizer={perfConfig.enableVisualizer}
          enableVinylSpin={perfConfig.enableVinylSpin}
          visualizerFps={perfConfig.visualizerFps}
          visualizerDpr={perfConfig.visualizerDpr}
          visualizerBins={perfConfig.visualizerBins}
          simpleBars={perfConfig.useMinimalShadows}
          useSimpleBackground={perfConfig.useSimpleBackground}
          lowEndActive={perfConfig.lowEndActive}
          equalizer={equalizer}
          sleepRemainingSec={sleepRemainingSec}
          analyserRef={analyserRef}
          audioRef={audioRef}
          onEnsureAudioGraph={ensureAudioGraph}
          onClose={handleCloseNowPlayingCb}
          onTogglePlay={handleTogglePlayCb}
          onNext={handleNext}
          onPrevious={handlePrevious}
          onSeek={handleSeek}
          onNotify={showToast}
          onVolumeChange={handleVolumeChangeCb}
          onToggleMute={handleToggleMuteCb}
          onToggleShuffle={() => setShuffle((s) => !s)}
          onCycleRepeat={() =>
            setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))
          }
          onToggleFavorite={handleToggleFavorite}
          onPlayQueueIndex={(idx) => {
            const id = queueIds[idx];
            if (id) void startTrack(id, queueIds, true);
          }}
          onMoveQueueItem={(from, to) => {
            if (to < 0 || to >= queueIds.length) return;
            setQueueIds((prev) => {
              const next = [...prev];
              const [item] = next.splice(from, 1);
              next.splice(to, 0, item);
              return next;
            });
          }}
          onRemoveQueueItem={(idx) => {
            setQueueIds((prev) => prev.filter((_, i) => i !== idx));
          }}
          onClearQueue={() => {
            setQueueIds(currentTrackId ? [currentTrackId] : []);
          }}
          onEqualizerChange={setEqualizer}
          onVisualizerStyleChange={(style) =>
            setPlayerSettings((prev) => ({ ...prev, visualizerStyle: style }))
          }
          onSetSleepTimer={handleSetSleepTimerCb}
          onUpdateLyrics={handleUpdateLyricsCb}
          onEditMetadata={setEditingTrack}
        />
      )}

      {/* Offline Video Player Modal */}
      {activeVideo && (
        <VideoPlayerModal
          video={activeVideo}
          playlist={activeVideoQueue}
          settings={videoSettings}
          onUpdateSettings={setVideoSettings}
          onClose={() => setActiveVideoId(null)}
          onSelectVideo={(vid) => openVideo(vid, videoQueueIds)}
          onReorderQueue={(from, to) =>
            setVideoQueueIds((prev) => {
              const base = prev.length > 0 ? prev : videos.map((v) => v.id);
              return reorderIds(base, from, to);
            })
          }
          onToggleFavorite={handleToggleVideoFavorite}
          onUpdatePosition={handleUpdateVideoPosition}
          onUpdateSubtitle={handleUpdateVideoSubtitle}
          onUpdateSubtitleOffset={handleUpdateVideoSubtitleOffset}
          onImportVideo={handleOpenVideoPicker}
          enableBlur={perfConfig.enableBlur}
          showThumbnails={perfConfig.showVideoThumbnails}
        />
      )}

      {/* Metadata Editor Modal */}
      {editingTrack && (
        <MetadataModal
          track={editingTrack}
          onSave={(updated) => handleSaveMetadata(editingTrack.id, updated)}
          onClose={() => setEditingTrack(null)}
        />
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-xl text-xs font-medium shadow-2xl border vybe-border vybe-elevated text-[var(--vybe-text)] whitespace-nowrap max-w-[90vw] truncate ${
            nowPlayingOpen ? 'vybe-toast-top' : 'vybe-toast-bottom'
          }`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
