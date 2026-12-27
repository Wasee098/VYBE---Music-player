export type NavSection = 'home' | 'search' | 'library' | 'playlists' | 'settings';

export type LibraryTab = 'tracks' | 'albums' | 'artists' | 'folders' | 'videos';

export type RepeatMode = 'off' | 'all' | 'one';

export type ThemeMode = 'amoled' | 'dark' | 'light';

export type ThemePresetId =
  | 'spotify-green'
  | 'crimson-red'
  | 'ocean-blue'
  | 'purple-neon'
  | 'orange'
  | 'custom';

export type BackgroundStyle = 'none' | 'ambient-glow' | 'subtle-grid' | 'custom-image';

export type PlayerLayoutStyle = 'centered' | 'compact' | 'vinyl';

export type VisualizerStyle = 'bars' | 'wave' | 'ring';

export type TitleDisplayMode = 'filename' | 'id3';

export type PerformanceProfile = 'battery-saver' | 'balanced' | 'performance';

export interface ThemeSettings {
  mode: ThemeMode;
  preset: ThemePresetId;
  accentColor: string;
  dynamicArtworkColor: boolean;
  backgroundStyle: BackgroundStyle;
  customBackgroundDataUrl?: string;
}

export interface PlayerSettings {
  layoutStyle: PlayerLayoutStyle;
  visualizerStyle: VisualizerStyle;
  titleDisplayMode: TitleDisplayMode;
  performanceProfile: PerformanceProfile;
  lowEndDeviceMode: boolean;
  showFormatBadge: boolean;
  enableCrossfade: boolean;
  gaplessPlayback: boolean;
  lowRamMode: boolean;
  autoScanOnStart: boolean;
}

export interface EqualizerBand {
  frequency: number;
  label: string;
  gain: number; // -12 to +12 dB
}

export interface EqualizerSettings {
  enabled: boolean;
  presetName: string;
  bands: EqualizerBand[];
}

export type MediaSourceType = 'blob' | 'mediastore' | 'saf';

export interface AudioTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  year?: number;
  duration: number;
  folder: string;
  fileName: string;
  displayFileName?: string;
  id3Title?: string;
  customTitle?: string;
  fingerprint?: string;
  mimeType: string;
  format: string;
  sizeBytes: number;
  artworkUrl?: string;
  lyrics?: string;
  favorite: boolean;
  playCount: number;
  addedAt: number;
  lastPlayedAt?: number;
  isSample?: boolean;
  blobStored?: boolean;
  missingFile?: boolean;
  /** Persisted Android SAF or MediaStore content URI for lightweight native playback. */
  nativeUri?: string;
  /** Native-accessible artwork URI (e.g. MediaStore albumart content:// URI) for Media3 lock-screen & notifications. */
  nativeArtworkUri?: string;
  /** Origin of the media entry so incremental MediaStore scans never affect blob/SAF imports. */
  source?: MediaSourceType;
  /** Last modified timestamp in epoch milliseconds reported by MediaStore. */
  dateModified?: number;
  /** Android MediaStore row _ID string when indexed natively. */
  mediaStoreId?: string;
}

export type VideoSortOption = 'recent' | 'title' | 'duration' | 'size' | 'lastPlayed';

export type SubtitleSize = 'small' | 'medium' | 'large';

export type SubtitleColor = '#FFFFFF' | '#FACC15' | '#4ADE80' | '#38BDF8';

export interface SubtitleStyleSettings {
  size: SubtitleSize;
  color: SubtitleColor;
  enabled: boolean;
}

export interface VideoSettings {
  volume: number;
  muted: boolean;
  playbackRate: number;
  repeat: RepeatMode;
  shuffle: boolean;
  subtitleStyle: SubtitleStyleSettings;
}

export interface VideoHistoryEntry {
  videoId: string;
  playedAt: number;
}

export interface VideoPlaylist {
  id: string;
  name: string;
  description: string;
  videoIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface VideoItem {
  id: string;
  title: string;
  folder: string;
  fileName: string;
  fingerprint?: string;
  mimeType: string;
  format: string;
  sizeBytes: number;
  duration: number;
  width?: number;
  height?: number;
  posterUrl?: string;
  lastPosition: number;
  addedAt: number;
  favorite?: boolean;
  playCount?: number;
  lastPlayedAt?: number;
  subtitleText?: string;
  subtitleName?: string;
  subtitleOffset?: number; // seconds offset (+/-) for sync adjustment
  isSample?: boolean;
  blobStored?: boolean;
  missingFile?: boolean;
  /** Persisted Android SAF or MediaStore content URI for lightweight playback. */
  nativeUri?: string;
  /** Origin of the media entry so incremental MediaStore scans never affect blob/SAF imports. */
  source?: MediaSourceType;
  /** Last modified timestamp in epoch milliseconds reported by MediaStore. */
  dateModified?: number;
  /** Android MediaStore row _ID string when indexed natively. */
  mediaStoreId?: string;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
  isSmart?: boolean;
  smartRule?: SmartPlaylistRule;
}

export type SmartPlaylistRule =
  | 'favorites'
  | 'recently-played'
  | 'most-played'
  | 'recently-added'
  | 'lossless-hq';

export interface HistoryEntry {
  trackId: string;
  playedAt: number;
}

export interface LyricLine {
  time: number; // seconds, -1 for untimed
  text: string;
}

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

export interface BackupPayload {
  version: number;
  exportedAt: number;
  app: 'VYBE';
  theme: ThemeSettings;
  player: PlayerSettings;
  equalizer: EqualizerSettings;
  playlists: Playlist[];
}
