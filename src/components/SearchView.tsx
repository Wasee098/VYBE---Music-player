import { memo, useEffect, useMemo, useState } from 'react';
import { Search as SearchIcon, X, Film } from 'lucide-react';
import type { AudioTrack, Playlist, VideoItem } from '../types/media';
import { formatTime, searchTracks } from '../utils/audioMath';
import { paginateItems } from '../utils/performance';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';

interface SearchViewProps {
  tracks: AudioTrack[];
  videos: VideoItem[];
  playlists: Playlist[];
  currentTrackId: string | null;
  isPlaying: boolean;
  showFormat: boolean;
  searchDebounceMs?: number;
  pageSize?: number;
  showVideoThumbnails?: boolean;
  enableHoverScale?: boolean;
  onPlayTrack: (trackId: string, queue?: string[]) => void;
  onOpenVideo: (videoId: string) => void;
  onToggleFavorite: (trackId: string) => void;
  onAddToQueue: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onEditMetadata: (track: AudioTrack) => void;
  onDeleteTrack: (trackId: string) => void;
}

export const SearchView = memo(function SearchView({
  tracks,
  videos,
  playlists,
  currentTrackId,
  isPlaying,
  showFormat,
  searchDebounceMs = 180,
  pageSize = 50,
  showVideoThumbnails = true,
  enableHoverScale = true,
  onPlayTrack,
  onOpenVideo,
  onToggleFavorite,
  onAddToQueue,
  onAddToPlaylist,
  onEditMetadata,
  onDeleteTrack,
}: SearchViewProps) {
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, searchDebounceMs);
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [visibleTracksCount, setVisibleTracksCount] = useState(pageSize);

  useEffect(() => {
    setVisibleTracksCount(pageSize);
  }, [debouncedQuery, selectedGenre, pageSize]);

  const genres = useMemo(() => {
    const set = new Set<string>();
    tracks.forEach((t) => {
      if (t.genre) set.add(t.genre);
    });
    return ['All', ...Array.from(set)];
  }, [tracks]);

  const filteredTracks = useMemo(() => {
    const base = searchTracks(tracks, debouncedQuery);
    if (selectedGenre === 'All') return base;
    return base.filter((t) => t.genre === selectedGenre);
  }, [tracks, debouncedQuery, selectedGenre]);

  const filteredTrackIds = useMemo(
    () => filteredTracks.map((t) => t.id),
    [filteredTracks]
  );

  const pagedTracks = useMemo(
    () => paginateItems(filteredTracks, visibleTracksCount),
    [filteredTracks, visibleTracksCount]
  );

  const filteredVideos = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.folder.toLowerCase().includes(q) ||
        v.format.toLowerCase().includes(q)
    );
  }, [videos, debouncedQuery]);

  return (
    <div className="space-y-6">
      <header className="space-y-4">
        <h1 className="text-3xl font-extrabold tracking-tight text-[var(--vybe-text)]">Search</h1>
        <div className="relative max-w-2xl">
          <SearchIcon
            className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[var(--vybe-text-muted)] pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search local songs, artists, albums, folders, or formats..."
            aria-label="Search local library"
            className="w-full pl-12 pr-11 py-3.5 rounded-2xl text-sm vybe-surface border vybe-border text-[var(--vybe-text)] placeholder:text-[var(--vybe-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-[var(--vybe-text-muted)] hover:text-[var(--vybe-text)]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Genre filter buttons */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {genres.map((genre) => {
            const active = selectedGenre === genre;
            return (
              <button
                key={genre}
                type="button"
                onClick={() => setSelectedGenre(genre)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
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
                {genre}
              </button>
            );
          })}
        </div>
      </header>

      {/* Audio Results */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-bold text-[var(--vybe-text)]">
            {query ? 'Matching audio tracks' : 'Browse local audio'}
          </h2>
          <span className="text-xs font-mono-num text-[var(--vybe-text-muted)]">
            {filteredTracks.length} {filteredTracks.length === 1 ? 'result' : 'results'}
          </span>
        </div>

        {filteredTracks.length === 0 ? (
          <div className="rounded-2xl vybe-surface border vybe-border p-10 text-center space-y-1">
            <p className="text-sm font-medium text-[var(--vybe-text)]">No matching tracks found</p>
            <p className="text-xs text-[var(--vybe-text-secondary)]">
              Try a different title, artist, album, format, or genre filter.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl vybe-surface border vybe-border p-2">
            {pagedTracks.visible.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                isCurrent={currentTrackId === track.id}
                isPlaying={isPlaying}
                showFormat={showFormat}
                playlists={playlists}
                onPlay={() => onPlayTrack(track.id, filteredTrackIds)}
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
                  onClick={() => setVisibleTracksCount((c) => c + pageSize)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold vybe-elevated text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)]"
                >
                  Load more ({pagedTracks.remaining} remaining)
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Video Results */}
      {filteredVideos.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-[var(--vybe-text)]">Local videos</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredVideos.map((video) => (
              <button
                key={video.id}
                type="button"
                onClick={() => onOpenVideo(video.id)}
                className="group rounded-2xl vybe-surface border vybe-border overflow-hidden text-left hover:bg-[var(--vybe-surface-elevated)] transition-colors"
              >
                <div className="relative aspect-video w-full overflow-hidden">
                  <ArtworkImage
                    src={video.posterUrl}
                    alt={video.title}
                    isVideo
                    disableImage={!showVideoThumbnails}
                    className={`w-full h-full ${
                      enableHoverScale ? 'group-hover:scale-[1.03] transition-transform duration-200' : ''
                    }`}
                  />
                </div>
                <div className="p-3.5">
                  <p className="text-sm font-semibold text-[var(--vybe-text)] truncate">{video.title}</p>
                  <p className="text-xs text-[var(--vybe-text-secondary)] mt-0.5 tabular-nums flex items-center gap-1.5">
                    <Film className="w-3.5 h-3.5" />
                    <span>{video.format}</span>
                    <span>·</span>
                    <span>{formatTime(video.duration)}</span>
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
});
