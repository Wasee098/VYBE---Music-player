import { memo, useEffect, useMemo, useState } from 'react';
import {
  Disc3,
  Folder,
  FolderPlus,
  Play,
  Upload,
  User,
} from 'lucide-react';
import type {
  AudioTrack,
  LibraryTab,
  Playlist,
  VideoHistoryEntry,
  VideoItem,
  VideoPlaylist,
} from '../types/media';
import { formatBytes } from '../utils/audioMath';
import { paginateItems } from '../utils/performance';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';
import { VideoLibraryView } from './VideoLibraryView';

interface LibraryViewProps {
  tracks: AudioTrack[];
  videos: VideoItem[];
  videoPlaylists: VideoPlaylist[];
  videoHistory: VideoHistoryEntry[];
  playlists: Playlist[];
  activeTab: LibraryTab;
  onTabChange: (tab: LibraryTab) => void;
  currentTrackId: string | null;
  isPlaying: boolean;
  showFormat: boolean;
  pageSize?: number;
  searchDebounceMs?: number;
  showVideoThumbnails?: boolean;
  enableHoverScale?: boolean;
  onPlayTrack: (trackId: string, queue?: string[]) => void;
  onOpenVideo: (videoId: string, queueIds?: string[]) => void;
  onDeleteVideo: (videoId: string) => void;
  onToggleVideoFavorite: (videoId: string) => void;
  onCreateVideoPlaylist: (name: string, description: string) => void;
  onRenameVideoPlaylist: (id: string, name: string) => void;
  onDeleteVideoPlaylist: (id: string) => void;
  onAddVideoToPlaylist: (videoId: string, playlistId: string) => void;
  onRemoveVideoFromPlaylist: (playlistId: string, videoId: string) => void;
  onReorderVideoPlaylist: (playlistId: string, fromIdx: number, toIdx: number) => void;
  onToggleFavorite: (trackId: string) => void;
  onAddToQueue: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onEditMetadata: (track: AudioTrack) => void;
  onDeleteTrack: (trackId: string) => void;
  onImportAudio: () => void;
  onImportVideo: () => void;
  onScanFolder: () => void;
}

const TABS: Array<{ id: LibraryTab; label: string }> = [
  { id: 'tracks', label: 'Tracks' },
  { id: 'albums', label: 'Albums' },
  { id: 'artists', label: 'Artists' },
  { id: 'folders', label: 'Folders' },
  { id: 'videos', label: 'Videos' },
];

export const LibraryView = memo(function LibraryView({
  tracks,
  videos,
  videoPlaylists,
  videoHistory,
  playlists,
  activeTab,
  onTabChange,
  currentTrackId,
  isPlaying,
  showFormat,
  pageSize = 50,
  searchDebounceMs = 180,
  showVideoThumbnails = true,
  enableHoverScale = true,
  onPlayTrack,
  onOpenVideo,
  onDeleteVideo,
  onToggleVideoFavorite,
  onCreateVideoPlaylist,
  onRenameVideoPlaylist,
  onDeleteVideoPlaylist,
  onAddVideoToPlaylist,
  onRemoveVideoFromPlaylist,
  onReorderVideoPlaylist,
  onToggleFavorite,
  onAddToQueue,
  onAddToPlaylist,
  onEditMetadata,
  onDeleteTrack,
  onImportAudio,
  onImportVideo,
  onScanFolder,
}: LibraryViewProps) {
  const [sortBy, setSortBy] = useState<'recent' | 'title' | 'artist' | 'plays'>('recent');
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(pageSize);

  useEffect(() => {
    setVisibleCount(pageSize);
  }, [sortBy, pageSize, activeTab]);

  const sortedTracks = useMemo(() => {
    const copy = [...tracks];
    if (sortBy === 'title') return copy.sort((a, b) => a.title.localeCompare(b.title));
    if (sortBy === 'artist') return copy.sort((a, b) => a.artist.localeCompare(b.artist));
    if (sortBy === 'plays') return copy.sort((a, b) => b.playCount - a.playCount);
    return copy.sort((a, b) => b.addedAt - a.addedAt);
  }, [tracks, sortBy]);

  const sortedTrackIds = useMemo(() => sortedTracks.map((t) => t.id), [sortedTracks]);
  const pagedTracks = useMemo(
    () => paginateItems(sortedTracks, visibleCount),
    [sortedTracks, visibleCount]
  );

  const albums = useMemo(() => {
    const map = new Map<string, { name: string; artist: string; artworkUrl?: string; tracks: AudioTrack[] }>();
    for (const t of tracks) {
      const key = `${t.album}::${t.artist}`;
      const existing = map.get(key);
      if (existing) existing.tracks.push(t);
      else map.set(key, { name: t.album, artist: t.artist, artworkUrl: t.artworkUrl, tracks: [t] });
    }
    return Array.from(map.values());
  }, [tracks]);

  const artists = useMemo(() => {
    const map = new Map<string, { name: string; artworkUrl?: string; tracks: AudioTrack[] }>();
    for (const t of tracks) {
      const existing = map.get(t.artist);
      if (existing) existing.tracks.push(t);
      else map.set(t.artist, { name: t.artist, artworkUrl: t.artworkUrl, tracks: [t] });
    }
    return Array.from(map.values());
  }, [tracks]);

  const folders = useMemo(() => {
    const map = new Map<string, AudioTrack[]>();
    for (const t of tracks) {
      const list = map.get(t.folder) ?? [];
      list.push(t);
      map.set(t.folder, list);
    }
    return Array.from(map.entries()).map(([folder, items]) => ({ folder, tracks: items }));
  }, [tracks]);

  const totalSize = useMemo(
    () => tracks.reduce((s, t) => s + t.sizeBytes, 0) + videos.reduce((s, v) => s + v.sizeBytes, 0),
    [tracks, videos]
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--vybe-text-muted)] mb-1 tabular-nums">
            {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} · {videos.length} {videos.length === 1 ? 'video' : 'videos'} · {formatBytes(totalSize)} local
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--vybe-text)]">
            Your Library
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={activeTab === 'videos' ? onImportVideo : onImportAudio}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap"
            style={{
              backgroundColor: 'var(--vybe-accent)',
              color: 'var(--vybe-accent-fg)',
            }}
          >
            <Upload className="w-4 h-4" />
            <span>{activeTab === 'videos' ? 'Import Video' : 'Import Audio'}</span>
          </button>
          <button
            type="button"
            onClick={onScanFolder}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium vybe-elevated text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)] whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4" />
            <span>Scan Folder</span>
          </button>
        </div>
      </header>

      {/* Segmented tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Library view tabs"
          className="flex items-center gap-0.5 sm:gap-1 p-1 rounded-xl vybe-surface border vybe-border overflow-x-auto max-w-full"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  onTabChange(tab.id);
                  setSelectedGroup(null);
                }}
                className={`px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[var(--vybe-surface-elevated)] text-[var(--vybe-text)] font-semibold'
                    : 'text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === 'tracks' && (
          <label className="flex items-center gap-2 text-xs text-[var(--vybe-text-secondary)]">
            <span>Sort by</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="px-2.5 py-1.5 rounded-lg text-xs vybe-surface border vybe-border text-[var(--vybe-text)] focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
            >
              <option value="recent">Recently Added</option>
              <option value="title">Title (A–Z)</option>
              <option value="artist">Artist (A–Z)</option>
              <option value="plays">Most Played</option>
            </select>
          </label>
        )}
      </div>

      {/* TRACKS TAB */}
      {activeTab === 'tracks' && (
        <div className="rounded-2xl vybe-surface border vybe-border p-2">
          {sortedTracks.length === 0 ? (
            <p className="p-8 text-center text-sm text-[var(--vybe-text-secondary)]">
              No audio tracks imported yet. Click Import Audio or Scan Folder to begin.
            </p>
          ) : (
            <>
              {pagedTracks.visible.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  isCurrent={currentTrackId === track.id}
                  isPlaying={isPlaying}
                  showFormat={showFormat}
                  playlists={playlists}
                  onPlay={() => onPlayTrack(track.id, sortedTrackIds)}
                  onToggleFavorite={() => onToggleFavorite(track.id)}
                  onAddToQueue={() => onAddToQueue(track.id)}
                  onAddToPlaylist={(pid) => onAddToPlaylist(track.id, pid)}
                  onEditMetadata={() => onEditMetadata(track)}
                  onDelete={() => onDeleteTrack(track.id)}
                />
              ))}
              {pagedTracks.hasMore && (
                <div className="p-2 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + pageSize)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold vybe-elevated text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)]"
                  >
                    Load more ({pagedTracks.remaining} remaining)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ALBUMS TAB */}
      {activeTab === 'albums' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {albums.map((album) => {
              const key = `${album.name}::${album.artist}`;
              const expanded = selectedGroup === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedGroup(expanded ? null : key)}
                  className={`vybe-card-cv p-3 rounded-2xl vybe-surface border text-left ${
                    expanded
                      ? 'border-[var(--vybe-accent)] bg-[var(--vybe-surface-elevated)]'
                      : 'vybe-border hover:bg-[var(--vybe-surface-elevated)]'
                  }`}
                >
                  <div className="aspect-square rounded-xl overflow-hidden mb-3">
                    <ArtworkImage
                      src={album.artworkUrl}
                      alt={album.name}
                      fallbackTitle={album.name}
                      className="w-full h-full"
                    />
                  </div>
                  <p className="text-sm font-semibold text-[var(--vybe-text)] truncate">{album.name}</p>
                  <p className="text-xs text-[var(--vybe-text-secondary)] truncate mt-0.5">
                    {album.artist} · {album.tracks.length} {album.tracks.length === 1 ? 'track' : 'tracks'}
                  </p>
                </button>
              );
            })}
          </div>
          {selectedGroup && (
            <div className="rounded-2xl vybe-surface border vybe-border p-3 space-y-1">
              {(albums.find((a) => `${a.name}::${a.artist}` === selectedGroup)?.tracks ?? []).map((t, i, arr) => (
                <TrackRow
                  key={t.id}
                  track={t}
                  index={i}
                  isCurrent={currentTrackId === t.id}
                  isPlaying={isPlaying}
                  showFormat={showFormat}
                  playlists={playlists}
                  onPlay={() => onPlayTrack(t.id, arr.map((x) => x.id))}
                  onToggleFavorite={() => onToggleFavorite(t.id)}
                  onAddToQueue={() => onAddToQueue(t.id)}
                  onAddToPlaylist={(pid) => onAddToPlaylist(t.id, pid)}
                  onEditMetadata={() => onEditMetadata(t)}
                  onDelete={() => onDeleteTrack(t.id)}
                />
              ))}
            </div>
          )}
          {albums.length === 0 && (
            <div className="rounded-2xl vybe-surface border vybe-border p-10 text-center text-sm text-[var(--vybe-text-secondary)]">
              <Disc3 className="w-8 h-8 mx-auto mb-2 opacity-60" />
              No albums indexed yet.
            </div>
          )}
        </div>
      )}

      {/* ARTISTS TAB */}
      {activeTab === 'artists' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {artists.map((artist) => {
              const expanded = selectedGroup === artist.name;
              return (
                <button
                  key={artist.name}
                  type="button"
                  onClick={() => setSelectedGroup(expanded ? null : artist.name)}
                  className={`vybe-card-cv p-4 rounded-2xl vybe-surface border text-center ${
                    expanded
                      ? 'border-[var(--vybe-accent)] bg-[var(--vybe-surface-elevated)]'
                      : 'vybe-border hover:bg-[var(--vybe-surface-elevated)]'
                  }`}
                >
                  <div className="w-24 h-24 mx-auto rounded-full overflow-hidden mb-3">
                    <ArtworkImage
                      src={artist.artworkUrl}
                      alt={artist.name}
                      className="w-full h-full"
                    />
                  </div>
                  <p className="text-sm font-semibold text-[var(--vybe-text)] truncate">{artist.name}</p>
                  <p className="text-xs text-[var(--vybe-text-secondary)] mt-0.5 tabular-nums">
                    {artist.tracks.length} {artist.tracks.length === 1 ? 'track' : 'tracks'}
                  </p>
                </button>
              );
            })}
          </div>
          {selectedGroup && (
            <div className="rounded-2xl vybe-surface border vybe-border p-3 space-y-1">
              {(artists.find((a) => a.name === selectedGroup)?.tracks ?? []).map((t, i, arr) => (
                <TrackRow
                  key={t.id}
                  track={t}
                  index={i}
                  isCurrent={currentTrackId === t.id}
                  isPlaying={isPlaying}
                  showFormat={showFormat}
                  playlists={playlists}
                  onPlay={() => onPlayTrack(t.id, arr.map((x) => x.id))}
                  onToggleFavorite={() => onToggleFavorite(t.id)}
                  onAddToQueue={() => onAddToQueue(t.id)}
                  onAddToPlaylist={(pid) => onAddToPlaylist(t.id, pid)}
                  onEditMetadata={() => onEditMetadata(t)}
                  onDelete={() => onDeleteTrack(t.id)}
                />
              ))}
            </div>
          )}
          {artists.length === 0 && (
            <div className="rounded-2xl vybe-surface border vybe-border p-10 text-center text-sm text-[var(--vybe-text-secondary)]">
              <User className="w-8 h-8 mx-auto mb-2 opacity-60" />
              No artists indexed yet.
            </div>
          )}
        </div>
      )}

      {/* FOLDERS TAB */}
      {activeTab === 'folders' && (
        <div className="space-y-3">
          {folders.map(({ folder, tracks: items }) => {
            const expanded = selectedGroup === folder;
            return (
              <div key={folder} className="rounded-2xl vybe-surface border vybe-border overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSelectedGroup(expanded ? null : folder)}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--vybe-surface-elevated)] transition-colors text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Folder className="w-5 h-5 shrink-0" style={{ color: 'var(--vybe-accent)' }} />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--vybe-text)] truncate">{folder}</p>
                      <p className="text-xs text-[var(--vybe-text-secondary)] tabular-nums">
                        {items.length} {items.length === 1 ? 'file' : 'files'}
                      </p>
                    </div>
                  </div>
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      if (items[0]) onPlayTrack(items[0].id, items.map((x) => x.id));
                    }}
                    className="p-2 rounded-full vybe-elevated text-[var(--vybe-text)] hover:opacity-80"
                    role="button"
                    tabIndex={0}
                    aria-label={`Play folder ${folder}`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && items[0]) {
                        e.stopPropagation();
                        onPlayTrack(items[0].id, items.map((x) => x.id));
                      }
                    }}
                  >
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  </span>
                </button>
                {expanded && (
                  <div className="px-2 pb-2 border-t vybe-border">
                    {items.map((t, i) => (
                      <TrackRow
                        key={t.id}
                        track={t}
                        index={i}
                        isCurrent={currentTrackId === t.id}
                        isPlaying={isPlaying}
                        showFormat={showFormat}
                        playlists={playlists}
                        onPlay={() => onPlayTrack(t.id, items.map((x) => x.id))}
                        onToggleFavorite={() => onToggleFavorite(t.id)}
                        onAddToQueue={() => onAddToQueue(t.id)}
                        onAddToPlaylist={(pid) => onAddToPlaylist(t.id, pid)}
                        onEditMetadata={() => onEditMetadata(t)}
                        onDelete={() => onDeleteTrack(t.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {folders.length === 0 && (
            <div className="rounded-2xl vybe-surface border vybe-border p-10 text-center text-sm text-[var(--vybe-text-secondary)]">
              Scan a local folder to browse tracks by directory.
            </div>
          )}
        </div>
      )}

      {/* VIDEOS TAB — Dedicated Offline Video Library */}
      {activeTab === 'videos' && (
        <VideoLibraryView
          videos={videos}
          videoPlaylists={videoPlaylists}
          videoHistory={videoHistory}
          pageSize={pageSize}
          searchDebounceMs={searchDebounceMs}
          showThumbnails={showVideoThumbnails}
          enableHoverScale={enableHoverScale}
          onOpenVideo={onOpenVideo}
          onDeleteVideo={onDeleteVideo}
          onToggleVideoFavorite={onToggleVideoFavorite}
          onImportVideo={onImportVideo}
          onCreateVideoPlaylist={onCreateVideoPlaylist}
          onRenameVideoPlaylist={onRenameVideoPlaylist}
          onDeleteVideoPlaylist={onDeleteVideoPlaylist}
          onAddVideoToPlaylist={onAddVideoToPlaylist}
          onRemoveVideoFromPlaylist={onRemoveVideoFromPlaylist}
          onReorderVideoPlaylist={onReorderVideoPlaylist}
        />
      )}
    </div>
  );
});
