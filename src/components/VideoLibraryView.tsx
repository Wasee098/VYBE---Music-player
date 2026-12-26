import { memo, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Film,
  Folder,
  Heart,
  ListPlus,
  ListVideo,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  VideoHistoryEntry,
  VideoItem,
  VideoPlaylist,
  VideoSortOption,
} from '../types/media';
import { formatBytes, formatTime } from '../utils/audioMath';
import {
  formatResolution,
  getContinueWatchingVideos,
  getRecentlyPlayedVideos,
  getResumeProgressPercent,
  searchAndSortVideos,
} from '../utils/videoUtils';
import { paginateItems } from '../utils/performance';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { ArtworkImage } from './ArtworkImage';

type VideoSubView = 'all' | 'continue' | 'recent' | 'favorites' | 'folders' | 'playlists';

interface VideoLibraryViewProps {
  videos: VideoItem[];
  videoPlaylists: VideoPlaylist[];
  videoHistory: VideoHistoryEntry[];
  pageSize?: number;
  searchDebounceMs?: number;
  showThumbnails?: boolean;
  enableHoverScale?: boolean;
  onOpenVideo: (videoId: string, queueIds?: string[]) => void;
  onDeleteVideo: (videoId: string) => void;
  onToggleVideoFavorite: (videoId: string) => void;
  onImportVideo: () => void;
  onCreateVideoPlaylist: (name: string, description: string) => void;
  onRenameVideoPlaylist: (id: string, name: string) => void;
  onDeleteVideoPlaylist: (id: string) => void;
  onAddVideoToPlaylist: (videoId: string, playlistId: string) => void;
  onRemoveVideoFromPlaylist: (playlistId: string, videoId: string) => void;
  onReorderVideoPlaylist: (playlistId: string, fromIdx: number, toIdx: number) => void;
}

const SUB_TABS: Array<{ id: VideoSubView; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'continue', label: 'Continue Watching' },
  { id: 'recent', label: 'Recently Played' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'folders', label: 'Folders' },
  { id: 'playlists', label: 'Playlists' },
];

export const VideoLibraryView = memo(function VideoLibraryView({
  videos,
  videoPlaylists,
  videoHistory,
  pageSize = 24,
  searchDebounceMs = 180,
  showThumbnails = true,
  enableHoverScale = true,
  onOpenVideo,
  onDeleteVideo,
  onToggleVideoFavorite,
  onImportVideo,
  onCreateVideoPlaylist,
  onRenameVideoPlaylist,
  onDeleteVideoPlaylist,
  onAddVideoToPlaylist,
  onRemoveVideoFromPlaylist,
  onReorderVideoPlaylist,
}: VideoLibraryViewProps) {
  const [subView, setSubView] = useState<VideoSubView>('all');
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, searchDebounceMs);
  const [sortBy, setSortBy] = useState<VideoSortOption>('recent');
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  useEffect(() => {
    setVisibleCount(pageSize);
  }, [debouncedQuery, sortBy, subView, pageSize]);

  useEffect(() => {
    if (!openMenuId) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-video-menu-root="true"]')) return;
      setOpenMenuId(null);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [openMenuId]);

  // Create / rename playlist form states
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [newPlDesc, setNewPlDesc] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const continueWatching = useMemo(() => getContinueWatchingVideos(videos), [videos]);
  const recentlyPlayed = useMemo(
    () => getRecentlyPlayedVideos(videos, videoHistory),
    [videos, videoHistory]
  );
  const favorites = useMemo(() => videos.filter((v) => v.favorite), [videos]);

  const filteredVideos = useMemo(
    () => searchAndSortVideos(videos, debouncedQuery, sortBy, null),
    [videos, debouncedQuery, sortBy]
  );

  const filteredVideoIds = useMemo(
    () => filteredVideos.map((v) => v.id),
    [filteredVideos]
  );

  const pagedVideos = useMemo(
    () => paginateItems(filteredVideos, visibleCount),
    [filteredVideos, visibleCount]
  );

  const folders = useMemo(() => {
    const map = new Map<string, VideoItem[]>();
    for (const v of videos) {
      const list = map.get(v.folder) ?? [];
      list.push(v);
      map.set(v.folder, list);
    }
    return Array.from(map.entries()).map(([folder, items]) => ({ folder, videos: items }));
  }, [videos]);

  const videoMap = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos]);
  const selectedPlaylist = useMemo(
    () => videoPlaylists.find((p) => p.id === selectedPlaylistId) ?? null,
    [videoPlaylists, selectedPlaylistId]
  );

  const handleCreatePlaylistSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPlName.trim();
    if (!trimmed) return;
    onCreateVideoPlaylist(trimmed, newPlDesc.trim());
    setNewPlName('');
    setNewPlDesc('');
    setCreatingPlaylist(false);
  };

  const handleRenameSubmit = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    onRenameVideoPlaylist(id, trimmed);
    setRenamingId(null);
    setRenameDraft('');
  };

  const renderVideoCard = (video: VideoItem, queueIds: string[]) => {
    const res = formatResolution(video.width, video.height);
    const pct = getResumeProgressPercent(video);
    const menuOpen = openMenuId === video.id;

    return (
      <div
        key={video.id}
        className="vybe-card-cv group relative rounded-2xl vybe-surface border vybe-border overflow-visible flex flex-col"
      >
        <button
          type="button"
          onClick={() => onOpenVideo(video.id, queueIds)}
          aria-label={`Play video ${video.title}`}
          className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)] rounded-t-2xl overflow-hidden"
        >
          <div className="relative aspect-video w-full overflow-hidden bg-black/50">
            <ArtworkImage
              src={video.posterUrl}
              alt={video.title}
              isVideo
              disableImage={!showThumbnails}
              className={`w-full h-full ${
                enableHoverScale ? 'group-hover:scale-[1.03] transition-transform duration-200' : ''
              }`}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20 flex flex-col justify-between p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="px-2 py-0.5 rounded-md bg-black/65 text-[10px] font-semibold text-white/90 uppercase tracking-wide">
                  {video.format}
                </span>
                {res && (
                  <span className="px-2 py-0.5 rounded-md bg-black/65 text-[10px] font-mono-num text-white/85">
                    {res}
                  </span>
                )}
              </div>
              <div className="flex items-end justify-between">
                <span className="text-xs font-mono-num text-white/95 drop-shadow">
                  {formatTime(video.duration)}
                </span>
                <span
                  className="w-9 h-9 rounded-full flex items-center justify-center shadow-lg transition-transform duration-150 group-hover:scale-105"
                  style={{
                    backgroundColor: 'var(--vybe-accent)',
                    color: 'var(--vybe-accent-fg)',
                  }}
                >
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                </span>
              </div>
            </div>
            {pct > 1 && (
              <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/25">
                <div
                  className="h-full"
                  style={{ width: `${pct}%`, backgroundColor: 'var(--vybe-accent)' }}
                />
              </div>
            )}
          </div>
        </button>

        <div className="p-3.5 flex items-start justify-between gap-2 flex-1">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[var(--vybe-text)] truncate" title={video.fileName}>
              {video.title}
            </p>
            <p className="text-xs text-[var(--vybe-text-secondary)] mt-0.5 tabular-nums truncate">
              {formatBytes(video.sizeBytes)}
              {res ? ` · ${res}` : ''}
              {video.missingFile ? (
                <span className="text-amber-400 font-medium"> · File missing</span>
              ) : pct > 1 && video.lastPosition < video.duration - 1.5 ? (
                <span style={{ color: 'var(--vybe-accent)' }}> · Resume {formatTime(video.lastPosition)}</span>
              ) : null}
            </p>
            <p className="text-[11px] text-[var(--vybe-text-muted)] truncate mt-0.5">
              {video.folder}
              {video.subtitleName ? ` · CC: ${video.subtitleName}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-0.5 shrink-0 relative" data-video-menu-root="true">
            <button
              type="button"
              onClick={() => onToggleVideoFavorite(video.id)}
              aria-label={video.favorite ? `Unfavorite video ${video.title}` : `Favorite video ${video.title}`}
              className="p-1.5 rounded-lg text-[var(--vybe-text-muted)] hover:text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-elevated)]"
            >
              <Heart
                className="w-4 h-4"
                style={video.favorite ? { color: 'var(--vybe-accent)', fill: 'var(--vybe-accent)' } : undefined}
              />
            </button>

            <button
              type="button"
              onClick={() => setOpenMenuId(menuOpen ? null : video.id)}
              aria-label={`Add ${video.title} to video playlist`}
              aria-expanded={menuOpen}
              className="p-1.5 rounded-lg text-[var(--vybe-text-muted)] hover:text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-elevated)]"
            >
              <ListPlus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => onDeleteVideo(video.id)}
              aria-label={`Delete video ${video.title}`}
              className="p-1.5 rounded-lg text-[var(--vybe-text-muted)] hover:text-red-400 hover:bg-[var(--vybe-surface-elevated)]"
            >
              <Trash2 className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 bottom-9 z-40 w-48 rounded-xl vybe-elevated border vybe-border shadow-xl py-1.5 text-xs"
              >
                <div className="flex items-center justify-between px-3 py-1 text-[11px] font-medium text-[var(--vybe-text-muted)]">
                  <span>Add to playlist</span>
                  <button
                    type="button"
                    onClick={() => setOpenMenuId(null)}
                    aria-label="Close playlist menu"
                    className="hover:text-[var(--vybe-text)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {videoPlaylists.length === 0 ? (
                  <p className="px-3 py-1.5 text-[var(--vybe-text-secondary)]">
                    No playlists yet.
                  </p>
                ) : (
                  videoPlaylists.map((pl) => {
                    const exists = pl.videoIds.includes(video.id);
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onAddVideoToPlaylist(video.id, pl.id);
                          setOpenMenuId(null);
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-[var(--vybe-surface-hover)] text-[var(--vybe-text)] truncate"
                      >
                        {pl.name} {exists ? '✓' : ''}
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  if (videos.length === 0 && videoPlaylists.length === 0) {
    return (
      <div className="rounded-2xl vybe-surface border vybe-border p-10 text-center space-y-3">
        <Film className="w-10 h-10 mx-auto text-[var(--vybe-text-muted)]" />
        <p className="text-base font-semibold text-[var(--vybe-text)]">Your offline video library is empty</p>
        <p className="text-xs text-[var(--vybe-text-secondary)] max-w-md mx-auto">
          Import local MP4, WebM, MOV, MKV, or AVI files directly from your device. Videos stay privately on your device and stream efficiently without loading entire files into RAM.
        </p>
        <button
          type="button"
          onClick={onImportVideo}
          className="px-5 py-2.5 rounded-xl text-sm font-semibold"
          style={{
            backgroundColor: 'var(--vybe-accent)',
            color: 'var(--vybe-accent-fg)',
          }}
        >
          Import Local Video
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Search + Sort toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-[var(--vybe-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search videos, resolution, format, folder..."
            aria-label="Search videos"
            className="w-full pl-10 pr-8 py-2 rounded-xl text-xs vybe-surface border vybe-border text-[var(--vybe-text)] placeholder:text-[var(--vybe-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear video search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--vybe-text-muted)] hover:text-[var(--vybe-text)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <label className="flex items-center gap-2 text-xs text-[var(--vybe-text-secondary)]">
          <span>Sort by</span>
          <select
            aria-label="Sort videos"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as VideoSortOption)}
            className="px-2.5 py-1.5 rounded-lg text-xs vybe-surface border vybe-border text-[var(--vybe-text)] focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
          >
            <option value="recent">Recently Added</option>
            <option value="title">Title (A–Z)</option>
            <option value="duration">Duration</option>
            <option value="size">File Size</option>
            <option value="lastPlayed">Recently Played</option>
          </select>
        </label>
      </div>

      {/* Sub-navigation filter chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {SUB_TABS.map((t) => {
          const active = subView === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSubView(t.id);
                setSelectedFolder(null);
                if (t.id !== 'playlists') setSelectedPlaylistId(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'font-semibold'
                  : 'vybe-elevated text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)]'
              }`}
              style={
                active
                  ? { backgroundColor: 'var(--vybe-accent)', color: 'var(--vybe-accent-fg)' }
                  : undefined
              }
            >
              {t.label}
              {t.id === 'continue' && continueWatching.length > 0 ? ` (${continueWatching.length})` : ''}
              {t.id === 'favorites' && favorites.length > 0 ? ` (${favorites.length})` : ''}
              {t.id === 'playlists' && videoPlaylists.length > 0 ? ` (${videoPlaylists.length})` : ''}
            </button>
          );
        })}
      </div>

      {/* Continue Watching rail inside All view */}
      {subView === 'all' && !query && continueWatching.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4" style={{ color: 'var(--vybe-accent)' }} />
            <h2 className="text-sm font-bold text-[var(--vybe-text)]">Continue Watching</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {continueWatching.slice(0, 3).map((v) =>
              renderVideoCard(v, continueWatching.map((x) => x.id))
            )}
          </div>
        </section>
      )}

      {/* ALL VIDEOS */}
      {subView === 'all' && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--vybe-text)]">
              {query ? 'Matching Videos' : 'All Videos'}
            </h2>
            <span className="text-xs font-mono-num text-[var(--vybe-text-muted)]">
              {filteredVideos.length} {filteredVideos.length === 1 ? 'video' : 'videos'}
            </span>
          </div>
          {filteredVideos.length === 0 ? (
            <div className="rounded-2xl vybe-surface border vybe-border p-8 text-center text-sm text-[var(--vybe-text-secondary)]">
              No videos match "{query}".
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {pagedVideos.visible.map((v) =>
                  renderVideoCard(v, filteredVideoIds)
                )}
              </div>
              {pagedVideos.hasMore && (
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + pageSize)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold vybe-elevated text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)]"
                  >
                    Load more ({pagedVideos.remaining} remaining)
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* CONTINUE WATCHING TAB */}
      {subView === 'continue' && (
        continueWatching.length === 0 ? (
          <div className="rounded-2xl vybe-surface border vybe-border p-8 text-center text-sm text-[var(--vybe-text-secondary)]">
            No videos in progress yet. Pause a video partway through to resume here.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {continueWatching.map((v) =>
              renderVideoCard(v, continueWatching.map((x) => x.id))
            )}
          </div>
        )
      )}

      {/* RECENTLY PLAYED TAB */}
      {subView === 'recent' && (
        recentlyPlayed.length === 0 ? (
          <div className="rounded-2xl vybe-surface border vybe-border p-8 text-center text-sm text-[var(--vybe-text-secondary)]">
            No recently played videos yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {recentlyPlayed.map((v) =>
              renderVideoCard(v, recentlyPlayed.map((x) => x.id))
            )}
          </div>
        )
      )}

      {/* FAVORITES TAB */}
      {subView === 'favorites' && (
        favorites.length === 0 ? (
          <div className="rounded-2xl vybe-surface border vybe-border p-8 text-center text-sm text-[var(--vybe-text-secondary)]">
            Tap the heart icon on any video to add it to Favorites.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {favorites.map((v) =>
              renderVideoCard(v, favorites.map((x) => x.id))
            )}
          </div>
        )
      )}

      {/* FOLDERS TAB */}
      {subView === 'folders' && (
        <div className="space-y-3">
          {folders.map(({ folder, videos: items }) => {
            const expanded = selectedFolder === folder;
            return (
              <div key={folder} className="rounded-2xl vybe-surface border vybe-border overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSelectedFolder(expanded ? null : folder)}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--vybe-surface-elevated)] transition-colors text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Folder className="w-5 h-5 shrink-0" style={{ color: 'var(--vybe-accent)' }} />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--vybe-text)] truncate">{folder}</p>
                      <p className="text-xs text-[var(--vybe-text-secondary)] tabular-nums">
                        {items.length} {items.length === 1 ? 'video' : 'videos'}
                      </p>
                    </div>
                  </div>
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      if (items[0]) onOpenVideo(items[0].id, items.map((x) => x.id));
                    }}
                    className="p-2 rounded-full vybe-elevated text-[var(--vybe-text)] hover:opacity-80"
                    role="button"
                    tabIndex={0}
                    aria-label={`Play folder ${folder}`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && items[0]) {
                        e.stopPropagation();
                        onOpenVideo(items[0].id, items.map((x) => x.id));
                      }
                    }}
                  >
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  </span>
                </button>
                {expanded && (
                  <div className="p-4 pt-2 border-t vybe-border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {items.map((v) =>
                      renderVideoCard(v, items.map((x) => x.id))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* PLAYLISTS TAB */}
      {subView === 'playlists' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-[var(--vybe-text)] flex items-center gap-2">
              <ListVideo className="w-4 h-4" />
              <span>Video Playlists</span>
            </h2>
            <button
              type="button"
              onClick={() => setCreatingPlaylist((c) => !c)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold"
              style={{
                backgroundColor: 'var(--vybe-accent)',
                color: 'var(--vybe-accent-fg)',
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Video Playlist</span>
            </button>
          </div>

          {creatingPlaylist && (
            <form
              onSubmit={handleCreatePlaylistSubmit}
              className="rounded-2xl vybe-surface border vybe-border p-4 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={newPlName}
                  onChange={(e) => setNewPlName(e.target.value)}
                  placeholder="e.g. Watch Later"
                  aria-label="Video playlist name"
                  required
                  className="px-3.5 py-2 rounded-xl text-sm vybe-elevated border vybe-border text-[var(--vybe-text)] focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
                />
                <input
                  type="text"
                  value={newPlDesc}
                  onChange={(e) => setNewPlDesc(e.target.value)}
                  placeholder="Optional description"
                  aria-label="Video playlist description"
                  className="px-3.5 py-2 rounded-xl text-sm vybe-elevated border vybe-border text-[var(--vybe-text)] focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
                />
              </div>
              <div className="flex items-center gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setCreatingPlaylist(false)}
                  className="px-3 py-1.5 rounded-lg text-xs text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold"
                  style={{ backgroundColor: 'var(--vybe-accent)', color: 'var(--vybe-accent-fg)' }}
                >
                  Create Video Playlist
                </button>
              </div>
            </form>
          )}

          {videoPlaylists.length === 0 ? (
            <div className="rounded-2xl vybe-surface border vybe-border p-8 text-center text-sm text-[var(--vybe-text-secondary)]">
              Create a custom video playlist to organize clips and play them in sequence.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {videoPlaylists.map((pl) => {
                const active = selectedPlaylistId === pl.id;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => setSelectedPlaylistId(active ? null : pl.id)}
                    className={`p-4 rounded-2xl vybe-surface border text-left transition-colors ${
                      active
                        ? 'border-[var(--vybe-accent)] bg-[var(--vybe-surface-elevated)]'
                        : 'vybe-border hover:bg-[var(--vybe-surface-elevated)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[var(--vybe-text)] truncate">{pl.name}</p>
                      <span className="text-xs font-mono-num text-[var(--vybe-text-muted)] shrink-0">
                        {pl.videoIds.length} {pl.videoIds.length === 1 ? 'video' : 'videos'}
                      </span>
                    </div>
                    {pl.description && (
                      <p className="text-xs text-[var(--vybe-text-secondary)] truncate mt-1">
                        {pl.description}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {selectedPlaylist && (
            <div className="rounded-2xl vybe-surface border vybe-border p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {renamingId === selectedPlaylist.id ? (
                  <form
                    onSubmit={(e) => handleRenameSubmit(e, selectedPlaylist.id)}
                    className="flex items-center gap-2 flex-1"
                  >
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      aria-label="Rename video playlist"
                      className="px-3 py-1.5 rounded-lg text-sm vybe-elevated border vybe-border text-[var(--vybe-text)] focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
                      required
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold"
                      style={{ backgroundColor: 'var(--vybe-accent)', color: 'var(--vybe-accent-fg)' }}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingId(null)}
                      className="px-2 py-1.5 text-xs text-[var(--vybe-text-secondary)]"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <div>
                    <h3 className="text-base font-bold text-[var(--vybe-text)]">
                      {selectedPlaylist.name}
                    </h3>
                    {selectedPlaylist.description && (
                      <p className="text-xs text-[var(--vybe-text-secondary)]">
                        {selectedPlaylist.description}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  {selectedPlaylist.videoIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenVideo(selectedPlaylist.videoIds[0], selectedPlaylist.videoIds)
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold"
                      style={{
                        backgroundColor: 'var(--vybe-accent)',
                        color: 'var(--vybe-accent-fg)',
                      }}
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Play All</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setRenamingId(selectedPlaylist.id);
                      setRenameDraft(selectedPlaylist.name);
                    }}
                    aria-label="Rename playlist"
                    className="p-2 rounded-lg vybe-elevated text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteVideoPlaylist(selectedPlaylist.id);
                      setSelectedPlaylistId(null);
                    }}
                    aria-label="Delete playlist"
                    className="p-2 rounded-lg vybe-elevated text-red-400 hover:bg-red-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {selectedPlaylist.videoIds.length === 0 ? (
                <p className="text-xs text-[var(--vybe-text-secondary)] py-4 text-center">
                  No videos in this playlist yet. Click the + playlist icon on any video card to add it.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedPlaylist.videoIds.map((vid, idx) => {
                    const item = videoMap.get(vid);
                    if (!item) return null;
                    return (
                      <div
                        key={vid}
                        className="flex items-center gap-3 p-2 rounded-xl vybe-elevated"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenVideo(item.id, selectedPlaylist.videoIds)}
                          className="flex items-center gap-3 flex-1 min-w-0 text-left"
                        >
                          <ArtworkImage
                            src={item.posterUrl}
                            alt={item.title}
                            isVideo
                            disableImage={!showThumbnails}
                            className="w-20 aspect-video rounded-lg shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[var(--vybe-text)] truncate">
                              {item.title}
                            </p>
                            <p className="text-xs text-[var(--vybe-text-secondary)] tabular-nums">
                              {item.format} · {formatTime(item.duration)}
                              {formatResolution(item.width, item.height)
                                ? ` · ${formatResolution(item.width, item.height)}`
                                : ''}
                            </p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onReorderVideoPlaylist(selectedPlaylist.id, idx, idx - 1)}
                            aria-label={`Move ${item.title} up`}
                            className="p-1.5 rounded-lg text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === selectedPlaylist.videoIds.length - 1}
                            onClick={() => onReorderVideoPlaylist(selectedPlaylist.id, idx, idx + 1)}
                            aria-label={`Move ${item.title} down`}
                            className="p-1.5 rounded-lg text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveVideoFromPlaylist(selectedPlaylist.id, item.id)}
                            aria-label={`Remove ${item.title} from playlist`}
                            className="p-1.5 rounded-lg text-[var(--vybe-text-muted)] hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
