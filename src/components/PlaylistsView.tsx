import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Download,
  Heart,
  ListMusic,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  AudioWaveform,
  Check,
  X,
} from 'lucide-react';
import type { AudioTrack, Playlist, SmartPlaylistRule } from '../types/media';
import { filterSmartPlaylist } from '../utils/audioMath';
import { exportPlaylistToJson, exportPlaylistToM3U } from '../utils/backup';
import { SMART_PLAYLIST_DEFS } from '../data/seedLibrary';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';

interface PlaylistsViewProps {
  tracks: AudioTrack[];
  playlists: Playlist[];
  selectedPlaylistId: string | null;
  onSelectPlaylist: (id: string | null) => void;
  currentTrackId: string | null;
  isPlaying: boolean;
  showFormat: boolean;
  onCreatePlaylist: (name: string, description: string) => void;
  onRenamePlaylist: (id: string, name: string) => void;
  onDeletePlaylist: (id: string) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onImportPlaylistText: (content: string, fallbackName: string) => boolean;
  onPlayTrack: (trackId: string, queue?: string[]) => void;
  onToggleFavorite: (trackId: string) => void;
  onAddToQueue: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onEditMetadata: (track: AudioTrack) => void;
  onDeleteTrack: (trackId: string) => void;
}

const SMART_ICONS: Record<SmartPlaylistRule, typeof Heart> = {
  favorites: Heart,
  'recently-played': Clock,
  'most-played': TrendingUp,
  'recently-added': Sparkles,
  'lossless-hq': AudioWaveform,
};

function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const PlaylistsView = memo(function PlaylistsView({
  tracks,
  playlists,
  selectedPlaylistId,
  onSelectPlaylist,
  currentTrackId,
  isPlaying,
  showFormat,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onRemoveTrackFromPlaylist,
  onImportPlaylistText,
  onPlayTrack,
  onToggleFavorite,
  onAddToQueue,
  onAddToPlaylist,
  onEditMetadata,
  onDeleteTrack,
}: PlaylistsViewProps) {
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [formError, setFormError] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [importFeedback, setImportFeedback] = useState('');
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setRenaming(false);
    setRenameValue('');
  }, [selectedPlaylistId]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  const trackMap = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const smartCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const def of SMART_PLAYLIST_DEFS) {
      counts.set(def.id, filterSmartPlaylist(tracks, def.rule).length);
    }
    return counts;
  }, [tracks]);

  const smartDef = SMART_PLAYLIST_DEFS.find((d) => d.id === selectedPlaylistId);
  const userPlaylist = playlists.find((p) => p.id === selectedPlaylistId);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setFormError('Please enter a playlist name.');
      return;
    }
    onCreatePlaylist(newName.trim(), newDesc.trim());
    setNewName('');
    setNewDesc('');
    setFormError('');
    setCreating(false);
  };

  const handleImportFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const ok = onImportPlaylistText(reader.result, file.name.replace(/\.[^.]+$/, ''));
        setImportFeedback(
          ok ? `Imported playlist from ${file.name}.` : 'Could not parse playlist file (use .json or .m3u).'
        );
        if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = window.setTimeout(() => setImportFeedback(''), 3500);
      }
    };
    reader.readAsText(file);
  };

  // DETAIL VIEW
  if (smartDef || userPlaylist) {
    const resolvedTracks = smartDef
      ? filterSmartPlaylist(tracks, smartDef.rule)
      : (userPlaylist?.trackIds ?? [])
          .map((id) => trackMap.get(id))
          .filter((t): t is AudioTrack => Boolean(t));

    const title = smartDef?.name ?? userPlaylist?.name ?? 'Playlist';
    const description = smartDef?.description ?? userPlaylist?.description ?? '';
    const cover = resolvedTracks.find((t) => t.artworkUrl)?.artworkUrl;

    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => onSelectPlaylist(null)}
          className="inline-flex items-center gap-2 text-sm font-medium text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Playlists</span>
        </button>

        <div className="flex flex-col sm:flex-row sm:items-end gap-5 p-5 rounded-2xl vybe-surface border vybe-border">
          <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-xl overflow-hidden shrink-0">
            <ArtworkImage src={cover} alt={title} fallbackTitle={title} className="w-full h-full" />
          </div>
          <div className="space-y-2 flex-1 min-w-0">
            <p className="text-xs font-medium text-[var(--vybe-text-muted)]">
              {smartDef ? 'Smart playlist' : 'Custom playlist'} · {resolvedTracks.length}{' '}
              {resolvedTracks.length === 1 ? 'track' : 'tracks'}
            </p>
            {renaming && userPlaylist ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (renameValue.trim()) {
                    onRenamePlaylist(userPlaylist.id, renameValue.trim());
                    setRenaming(false);
                  }
                }}
                className="flex flex-wrap items-center gap-2 pt-0.5"
              >
                <input
                  type="text"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  aria-label="Rename playlist"
                  autoFocus
                  required
                  className="px-3 py-1.5 rounded-xl text-lg font-bold vybe-elevated border vybe-border text-[var(--vybe-text)] focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
                />
                <button
                  type="submit"
                  aria-label="Save playlist name"
                  className="p-2 rounded-xl"
                  style={{
                    backgroundColor: 'var(--vybe-accent)',
                    color: 'var(--vybe-accent-fg)',
                  }}
                >
                  <Check className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setRenaming(false)}
                  aria-label="Cancel rename"
                  className="p-2 rounded-xl vybe-elevated text-[var(--vybe-text-secondary)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--vybe-text)] truncate">
                {title}
              </h1>
            )}
            {description && (
              <p className="text-sm text-[var(--vybe-text-secondary)] max-w-xl">{description}</p>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                disabled={resolvedTracks.length === 0}
                onClick={() =>
                  resolvedTracks[0] &&
                  onPlayTrack(
                    resolvedTracks[0].id,
                    resolvedTracks.map((t) => t.id)
                  )
                }
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--vybe-accent)',
                  color: 'var(--vybe-accent-fg)',
                }}
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Play All</span>
              </button>

              {userPlaylist && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setRenameValue(userPlaylist.name);
                      setRenaming(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium vybe-elevated text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Rename</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadFile(
                        `${userPlaylist.name.toLowerCase().replace(/\s+/g, '-')}.json`,
                        exportPlaylistToJson(userPlaylist, tracks),
                        'application/json'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium vybe-elevated text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadFile(
                        `${userPlaylist.name.toLowerCase().replace(/\s+/g, '-')}.m3u`,
                        exportPlaylistToM3U(userPlaylist, tracks),
                        'audio/x-mpegurl'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium vybe-elevated text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export M3U</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeletePlaylist(userPlaylist.id);
                      onSelectPlaylist(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-red-400 vybe-elevated hover:bg-red-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="rounded-2xl vybe-surface border vybe-border p-2">
          {resolvedTracks.length === 0 ? (
            <p className="p-8 text-center text-sm text-[var(--vybe-text-secondary)]">
              No tracks in this playlist yet. Use the menu on any song to add it here.
            </p>
          ) : (
            resolvedTracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                isCurrent={currentTrackId === track.id}
                isPlaying={isPlaying}
                showFormat={showFormat}
                playlists={playlists}
                onPlay={() =>
                  onPlayTrack(
                    track.id,
                    resolvedTracks.map((t) => t.id)
                  )
                }
                onToggleFavorite={() => onToggleFavorite(track.id)}
                onAddToQueue={() => onAddToQueue(track.id)}
                onAddToPlaylist={(pid) => onAddToPlaylist(track.id, pid)}
                onEditMetadata={() => onEditMetadata(track)}
                onDelete={() => onDeleteTrack(track.id)}
                onRemoveFromPlaylist={
                  userPlaylist
                    ? () => onRemoveTrackFromPlaylist(userPlaylist.id, track.id)
                    : undefined
                }
              />
            ))
          )}
        </div>
      </div>
    );
  }

  // INDEX VIEW
  return (
    <div className="space-y-8">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--vybe-text-muted)] mb-1">
            {playlists.length} custom · {SMART_PLAYLIST_DEFS.length} smart collections
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--vybe-text)]">
            Playlists
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium vybe-elevated text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)] whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            <span>Import Playlist</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,.m3u,.m3u8"
            className="hidden"
            onChange={(e) => {
              handleImportFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap"
            style={{
              backgroundColor: 'var(--vybe-accent)',
              color: 'var(--vybe-accent-fg)',
            }}
          >
            <Plus className="w-4 h-4" />
            <span>New Playlist</span>
          </button>
        </div>
      </header>

      {importFeedback && (
        <p className="text-xs px-4 py-2.5 rounded-xl vybe-elevated border vybe-border text-[var(--vybe-text)]">
          {importFeedback}
        </p>
      )}

      {creating && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl vybe-surface border vybe-border p-5 space-y-3.5 max-w-xl"
        >
          <h2 className="text-base font-bold text-[var(--vybe-text)]">Create custom playlist</h2>
          {formError && <p className="text-xs text-red-400">{formError}</p>}
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--vybe-text-secondary)]">Name</span>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Late Night Drive"
              required
              autoFocus
              className="w-full px-3.5 py-2.5 rounded-xl text-sm vybe-elevated border vybe-border text-[var(--vybe-text)] focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--vybe-text-secondary)]">
              Description (optional)
            </span>
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Add a short note about this mood"
              className="w-full px-3.5 py-2.5 rounded-xl text-sm vybe-elevated border vybe-border text-[var(--vybe-text)] focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
            />
          </label>
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="submit"
              className="px-4 py-2 rounded-xl text-sm font-semibold"
              style={{
                backgroundColor: 'var(--vybe-accent)',
                color: 'var(--vybe-accent-fg)',
              }}
            >
              Create Playlist
            </button>
            <button
              type="button"
              onClick={() => {
                setCreating(false);
                setFormError('');
              }}
              className="px-4 py-2 rounded-xl text-sm font-medium text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Smart Playlists */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-[var(--vybe-text)]">Smart playlists</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {SMART_PLAYLIST_DEFS.map((def) => {
            const Icon = SMART_ICONS[def.rule];
            const count = smartCounts.get(def.id) ?? 0;
            return (
              <button
                key={def.id}
                type="button"
                onClick={() => onSelectPlaylist(def.id)}
                className="flex items-center gap-3.5 p-4 rounded-2xl vybe-surface border vybe-border hover:bg-[var(--vybe-surface-elevated)] transition-colors text-left"
              >
                <span
                  className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                  style={{ backgroundColor: 'var(--vybe-accent-soft)', color: 'var(--vybe-accent)' }}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--vybe-text)] truncate">{def.name}</p>
                  <p className="text-xs text-[var(--vybe-text-secondary)] truncate mt-0.5 tabular-nums">
                    {count} {count === 1 ? 'track' : 'tracks'} · {def.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Custom Playlists */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-[var(--vybe-text)]">Your playlists</h2>
        {playlists.length === 0 ? (
          <div className="rounded-2xl vybe-surface border vybe-border p-10 text-center space-y-2">
            <ListMusic className="w-8 h-8 mx-auto text-[var(--vybe-text-muted)]" />
            <p className="text-sm font-medium text-[var(--vybe-text)]">No custom playlists yet</p>
            <p className="text-xs text-[var(--vybe-text-secondary)]">
              Create one above or import a local JSON / M3U playlist file.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {playlists.map((pl) => {
              const firstTrack = pl.trackIds.map((id) => trackMap.get(id)).find(Boolean);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => onSelectPlaylist(pl.id)}
                  className="group p-3 rounded-2xl vybe-surface border vybe-border hover:bg-[var(--vybe-surface-elevated)] transition-colors text-left"
                >
                  <div className="aspect-square w-full rounded-xl overflow-hidden mb-3">
                    <ArtworkImage
                      src={firstTrack?.artworkUrl}
                      alt={pl.name}
                      fallbackTitle={pl.name}
                      className="w-full h-full group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  </div>
                  <p className="text-sm font-semibold text-[var(--vybe-text)] truncate">{pl.name}</p>
                  <p className="text-xs text-[var(--vybe-text-secondary)] mt-0.5 tabular-nums">
                    {pl.trackIds.length} {pl.trackIds.length === 1 ? 'track' : 'tracks'}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
});
