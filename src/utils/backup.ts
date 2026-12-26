import type {
  AudioTrack,
  BackupPayload,
  EqualizerSettings,
  PlayerSettings,
  Playlist,
  ThemeSettings,
} from '../types/media';
import { DEFAULT_THEME_SETTINGS, isValidHexColor, normalizeHex } from './themeUtils';
import { normalizePerformanceProfile } from './performance';

export const DEFAULT_EQUALIZER_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0],
  'Bass Boost': [6, 4, 0, 1, 2],
  Vocal: [-2, 1, 4, 3, 0],
  Electronic: [4, 2, -1, 3, 5],
  Acoustic: [3, 2, 1, 2, 3],
  'Late Night': [3, 1, -1, -2, -3],
};

export const DEFAULT_EQUALIZER_SETTINGS: EqualizerSettings = {
  enabled: false,
  presetName: 'Flat',
  bands: [
    { frequency: 60, label: '60Hz', gain: 0 },
    { frequency: 230, label: '230Hz', gain: 0 },
    { frequency: 910, label: '910Hz', gain: 0 },
    { frequency: 3600, label: '3.6kHz', gain: 0 },
    { frequency: 14000, label: '14kHz', gain: 0 },
  ],
};

export const DEFAULT_PLAYER_SETTINGS: PlayerSettings = {
  layoutStyle: 'centered',
  visualizerStyle: 'bars',
  titleDisplayMode: 'filename',
  performanceProfile: 'balanced',
  lowEndDeviceMode: false,
  showFormatBadge: true,
  enableCrossfade: false,
  gaplessPlayback: true,
  lowRamMode: false,
  autoScanOnStart: false,
};

export function createBackupPayload(
  theme: ThemeSettings,
  player: PlayerSettings,
  equalizer: EqualizerSettings,
  playlists: Playlist[]
): BackupPayload {
  return {
    version: 1,
    exportedAt: Date.now(),
    app: 'VYBE',
    theme: {
      ...theme,
      // Omit oversized base64 images from portable config backup if very large
      customBackgroundDataUrl:
        theme.customBackgroundDataUrl && theme.customBackgroundDataUrl.length < 300_000
          ? theme.customBackgroundDataUrl
          : undefined,
    },
    player,
    equalizer,
    playlists: playlists.filter((p) => !p.isSmart),
  };
}

export function validateBackupPayload(raw: string): BackupPayload | null {
  try {
    const parsed = JSON.parse(raw) as Partial<BackupPayload>;
    if (!parsed || typeof parsed !== 'object' || parsed.app !== 'VYBE') return null;

    const theme: ThemeSettings = {
      ...DEFAULT_THEME_SETTINGS,
      ...(parsed.theme ?? {}),
      accentColor:
        parsed.theme?.accentColor && isValidHexColor(parsed.theme.accentColor)
          ? normalizeHex(parsed.theme.accentColor)
          : DEFAULT_THEME_SETTINGS.accentColor,
    };

    const player: PlayerSettings = {
      ...DEFAULT_PLAYER_SETTINGS,
      ...(parsed.player ?? {}),
      titleDisplayMode: parsed.player?.titleDisplayMode === 'id3' ? 'id3' : 'filename',
      performanceProfile: normalizePerformanceProfile(parsed.player?.performanceProfile),
      lowEndDeviceMode: Boolean(parsed.player?.lowEndDeviceMode),
    };

    const equalizer: EqualizerSettings = {
      ...DEFAULT_EQUALIZER_SETTINGS,
      ...(parsed.equalizer ?? {}),
      bands: Array.isArray(parsed.equalizer?.bands) && parsed.equalizer.bands.length === 5
        ? parsed.equalizer.bands.map((b, i) => ({
            frequency: DEFAULT_EQUALIZER_SETTINGS.bands[i].frequency,
            label: DEFAULT_EQUALIZER_SETTINGS.bands[i].label,
            gain: Math.max(-12, Math.min(12, Number(b.gain) || 0)),
          }))
        : DEFAULT_EQUALIZER_SETTINGS.bands,
    };

    const playlists: Playlist[] = Array.isArray(parsed.playlists)
      ? parsed.playlists
          .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
          .map((p) => ({
            id: p.id,
            name: p.name.slice(0, 80),
            description: typeof p.description === 'string' ? p.description.slice(0, 200) : '',
            trackIds: Array.isArray(p.trackIds)
              ? p.trackIds.filter((id) => typeof id === 'string')
              : [],
            createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
            updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
          }))
      : [];

    return {
      version: 1,
      exportedAt: typeof parsed.exportedAt === 'number' ? parsed.exportedAt : Date.now(),
      app: 'VYBE',
      theme,
      player,
      equalizer,
      playlists,
    };
  } catch {
    return null;
  }
}

export function exportPlaylistToJson(playlist: Playlist, tracks: AudioTrack[]): string {
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const items = playlist.trackIds
    .map((id) => trackMap.get(id))
    .filter((t): t is AudioTrack => Boolean(t))
    .map((t) => ({
      id: t.id,
      title: t.title,
      artist: t.artist,
      album: t.album,
      fileName: t.fileName,
      duration: t.duration,
    }));

  return JSON.stringify(
    {
      format: 'vybe-playlist-v1',
      name: playlist.name,
      description: playlist.description,
      exportedAt: Date.now(),
      tracks: items,
    },
    null,
    2
  );
}

export function exportPlaylistToM3U(playlist: Playlist, tracks: AudioTrack[]): string {
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const lines = ['#EXTM3U', `#PLAYLIST:${playlist.name}`];
  for (const id of playlist.trackIds) {
    const t = trackMap.get(id);
    if (!t) continue;
    lines.push(`#EXTINF:${Math.round(t.duration)},${t.artist} - ${t.title}`);
    lines.push(t.fileName);
  }
  return lines.join('\n');
}

export function importPlaylistFromText(
  content: string,
  libraryTracks: AudioTrack[],
  fallbackName = 'Imported Playlist'
): Playlist | null {
  const trimmed = content.trim();
  if (!trimmed) return null;

  // JSON format
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        name?: string;
        description?: string;
        tracks?: Array<{ id?: string; fileName?: string; title?: string }>;
      };
      if (!parsed || typeof parsed !== 'object') return null;
      const matchedIds: string[] = [];
      for (const item of parsed.tracks ?? []) {
        const match = libraryTracks.find(
          (t) =>
            (item.id && t.id === item.id) ||
            (item.fileName && t.fileName.toLowerCase() === item.fileName.toLowerCase()) ||
            (item.title && t.title.toLowerCase() === item.title.toLowerCase())
        );
        if (match && !matchedIds.includes(match.id)) matchedIds.push(match.id);
      }
      return {
        id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: (parsed.name ?? fallbackName).trim().slice(0, 80) || fallbackName,
        description: (parsed.description ?? '').trim().slice(0, 200),
        trackIds: matchedIds,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    } catch {
      return null;
    }
  }

  // M3U format
  if (trimmed.includes('#EXTM3U') || trimmed.includes('#EXTINF')) {
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let name = fallbackName;
    const matchedIds: string[] = [];
    for (const line of lines) {
      if (line.startsWith('#PLAYLIST:')) {
        name = line.slice('#PLAYLIST:'.length).trim() || fallbackName;
      } else if (!line.startsWith('#')) {
        const fileName = line.split(/[\\/]/).pop()?.toLowerCase() ?? line.toLowerCase();
        const match = libraryTracks.find((t) => t.fileName.toLowerCase() === fileName);
        if (match && !matchedIds.includes(match.id)) matchedIds.push(match.id);
      }
    }
    return {
      id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      description: 'Imported from M3U playlist file',
      trackIds: matchedIds,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  return null;
}
