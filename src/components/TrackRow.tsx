import { memo, useMemo, useState, useRef, useEffect } from 'react';
import {
  Heart,
  MoreHorizontal,
  Pause,
  Play,
  ListPlus,
  Pencil,
  Trash2,
  ListEnd,
} from 'lucide-react';
import type { AudioTrack, Playlist } from '../types/media';
import { formatTime } from '../utils/audioMath';
import { formatPlayCount } from '../utils/playCount';
import { ArtworkImage } from './ArtworkImage';

interface TrackRowProps {
  track: AudioTrack;
  index?: number;
  isCurrent: boolean;
  isPlaying: boolean;
  showFormat?: boolean;
  playlists: Playlist[];
  onPlay: () => void;
  onToggleFavorite: () => void;
  onAddToQueue: () => void;
  onAddToPlaylist: (playlistId: string) => void;
  onEditMetadata: () => void;
  onDelete: () => void;
  onRemoveFromPlaylist?: () => void;
}

export const TrackRow = memo(function TrackRow({
  track,
  index,
  isCurrent,
  isPlaying,
  showFormat = true,
  playlists,
  onPlay,
  onToggleFavorite,
  onAddToQueue,
  onAddToPlaylist,
  onEditMetadata,
  onDelete,
  onRemoveFromPlaylist,
}: TrackRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [menuOpen]);

  const userPlaylists = useMemo(
    () => playlists.filter((p) => !p.isSmart),
    [playlists]
  );

  return (
    <div
      className={`${
        menuOpen ? 'relative z-40' : 'vybe-row-cv'
      } group flex items-center gap-3 px-2.5 sm:px-3 py-2 rounded-xl ${
        isCurrent
          ? 'bg-[var(--vybe-surface-elevated)]'
          : 'hover:bg-[var(--vybe-surface-elevated)]/70'
      }`}
    >
      {/* Play trigger & artwork */}
      <button
        type="button"
        onClick={onPlay}
        aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
        className="flex items-center gap-3 flex-1 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)] rounded-lg"
      >
        {typeof index === 'number' && (
          <span
            className={`hidden sm:inline-flex w-6 justify-center text-xs font-mono-num shrink-0 ${
              isCurrent ? 'text-[var(--vybe-accent)] font-semibold' : 'text-[var(--vybe-text-muted)]'
            }`}
          >
            {isCurrent && isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              index + 1
            )}
          </span>
        )}

        <div className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0">
          <ArtworkImage
            src={track.artworkUrl}
            alt={track.album}
            fallbackTitle={track.title}
            className="w-full h-full"
          />
          <span
            className={`absolute inset-0 flex items-center justify-center bg-black/45 transition-opacity duration-150 ${
              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
            aria-hidden="true"
          >
            {isCurrent && isPlaying ? (
              <Pause className="w-4 h-4 text-white fill-white" />
            ) : (
              <Play className="w-4 h-4 text-white fill-white ml-0.5" />
            )}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <p
            className={`text-sm font-medium truncate leading-snug ${
              isCurrent ? 'text-[var(--vybe-accent)]' : 'text-[var(--vybe-text)]'
            }`}
          >
            {track.title}
          </p>
          <p className="text-xs text-[var(--vybe-text-secondary)] truncate leading-snug">
            <span>{track.artist}</span>
            <span aria-hidden="true" className="mx-1.5 opacity-50">·</span>
            <span>{track.album}</span>
            {track.missingFile && (
              <>
                <span aria-hidden="true" className="mx-1.5 opacity-50">·</span>
                <span className="text-amber-400 font-medium">File missing</span>
              </>
            )}
            {showFormat && !track.missingFile && (
              <>
                <span aria-hidden="true" className="hidden sm:inline mx-1.5 opacity-50">·</span>
                <span className="hidden sm:inline text-[var(--vybe-text-muted)]">{track.format}</span>
              </>
            )}
            {(track.playCount ?? 0) > 0 && (
              <>
                <span aria-hidden="true" className="mx-1.5 opacity-50">·</span>
                <span
                  data-testid="track-play-count"
                  className="text-[var(--vybe-text-muted)] font-mono-num"
                >
                  {formatPlayCount(track.playCount)}
                </span>
              </>
            )}
          </p>
        </div>
      </button>

      {/* Actions */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onToggleFavorite}
          aria-label={track.favorite ? `Unfavorite ${track.title}` : `Favorite ${track.title}`}
          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full text-[var(--vybe-text-muted)] hover:text-[var(--vybe-text)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
        >
          <Heart
            className="w-4 h-4"
            style={track.favorite ? { color: 'var(--vybe-accent)', fill: 'var(--vybe-accent)' } : undefined}
          />
        </button>

        <span className="hidden sm:inline-block w-11 text-right text-xs font-mono-num text-[var(--vybe-text-muted)]">
          {formatTime(track.duration)}
        </span>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={`More actions for ${track.title}`}
            aria-expanded={menuOpen}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full text-[var(--vybe-text-muted)] hover:text-[var(--vybe-text)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-10 z-50 w-52 rounded-xl vybe-elevated border vybe-border shadow-xl py-1.5 text-sm"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onAddToQueue();
                  setMenuOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)]"
              >
                <ListEnd className="w-4 h-4 text-[var(--vybe-text-secondary)]" />
                <span>Add to queue</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onEditMetadata();
                  setMenuOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)]"
              >
                <Pencil className="w-4 h-4 text-[var(--vybe-text-secondary)]" />
                <span>Edit details &amp; lyrics</span>
              </button>

              {userPlaylists.length > 0 && (
                <div className="border-t vybe-border my-1 pt-1">
                  <p className="px-3.5 py-1 text-[11px] font-medium text-[var(--vybe-text-muted)]">
                    Add to playlist
                  </p>
                  {userPlaylists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onAddToPlaylist(pl.id);
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-1.5 text-left text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)] truncate"
                    >
                      <ListPlus className="w-3.5 h-3.5 text-[var(--vybe-text-secondary)] shrink-0" />
                      <span className="truncate">{pl.name}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="border-t vybe-border my-1 pt-1">
                {onRemoveFromPlaylist && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onRemoveFromPlaylist();
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)]"
                  >
                    <Trash2 className="w-4 h-4 text-[var(--vybe-text-secondary)]" />
                    <span>Remove from playlist</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onDelete();
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-red-400 hover:bg-[var(--vybe-surface-hover)]"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete from library</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
