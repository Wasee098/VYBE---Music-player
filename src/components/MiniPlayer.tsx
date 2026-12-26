import { memo } from 'react';
import { Heart, Pause, Play, SkipForward, SkipBack, Volume2, VolumeX, Maximize2 } from 'lucide-react';
import type { AudioTrack } from '../types/media';
import { formatTime } from '../utils/audioMath';
import { type PlaybackTimeStore, usePlaybackTime } from '../hooks/usePlaybackTime';
import { ArtworkImage } from './ArtworkImage';

interface MiniPlayerProps {
  track: AudioTrack | null;
  isPlaying: boolean;
  timeStore: PlaybackTimeStore;
  volume: number;
  isMuted: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onToggleFavorite: (trackId: string) => void;
  onSeek: (time: number) => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onOpenNowPlaying: () => void;
}

export const MiniPlayer = memo(function MiniPlayer({
  track,
  isPlaying,
  timeStore,
  volume,
  isMuted,
  onTogglePlay,
  onNext,
  onPrevious,
  onToggleFavorite,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onOpenNowPlaying,
}: MiniPlayerProps) {
  const { currentTime, duration } = usePlaybackTime(timeStore);
  if (!track) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      role="region"
      aria-label="Now playing mini player"
      className="fixed lg:sticky bottom-14 lg:bottom-0 left-0 right-0 z-30 vybe-glass border-t vybe-border"
    >
      {/* Thin interactive progress line across top edge on mobile */}
      <div className="lg:hidden relative h-[2px] w-full bg-[var(--vybe-surface-elevated)]">
        <div
          className="h-full transition-[width] duration-150 ease-linear"
          style={{ width: `${progressPct}%`, backgroundColor: 'var(--vybe-accent)' }}
        />
      </div>

      <div className="flex items-center justify-between gap-3 px-3 lg:px-5 h-14 lg:h-[76px] max-w-full">
        {/* Track Info — clicks open full-screen Now Playing */}
        <button
          type="button"
          onClick={onOpenNowPlaying}
          className="flex items-center gap-3 min-w-0 flex-1 lg:flex-none lg:w-[280px] text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
          aria-label={`Open full player for ${track.title}`}
        >
          <ArtworkImage
            src={track.artworkUrl}
            alt={track.album}
            className="w-11 h-11 lg:w-12 lg:h-12 rounded-lg shrink-0"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--vybe-text)] truncate leading-snug">
              {track.title}
            </p>
            <p className="text-xs text-[var(--vybe-text-secondary)] truncate leading-snug">
              {track.artist}
            </p>
          </div>
        </button>

        {/* Center Desktop Controls & Seek Bar */}
        <div className="hidden lg:flex flex-col items-center justify-center flex-1 max-w-xl gap-1.5 px-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onPrevious}
              aria-label="Previous track"
              className="p-2 rounded-full text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause playback' : 'Play playback'}
              className="w-9 h-9 rounded-full flex items-center justify-center transition-transform duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--vybe-accent)]"
              style={{
                backgroundColor: 'var(--vybe-accent)',
                color: 'var(--vybe-accent-fg)',
              }}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onNext}
              aria-label="Next track"
              className="p-2 rounded-full text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>
          </div>

          <div className="w-full flex items-center gap-2.5">
            <span className="text-[11px] font-mono-num text-[var(--vybe-text-muted)] w-10 text-right">
              {formatTime(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={duration || 1}
              step={0.1}
              value={Math.min(currentTime, duration || 1)}
              onChange={(e) => onSeek(Number.parseFloat(e.target.value))}
              aria-label="Seek track position"
              className="vybe-slider flex-1 h-4"
              style={{
                backgroundImage: `linear-gradient(to right, var(--vybe-accent) 0%, var(--vybe-accent) ${progressPct}%, var(--vybe-surface-hover) ${progressPct}%, var(--vybe-surface-hover) 100%)`,
                backgroundSize: '100% 4px',
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'center',
              }}
            />
            <span className="text-[11px] font-mono-num text-[var(--vybe-text-muted)] w-10">
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 lg:gap-2 shrink-0 lg:w-[240px] justify-end">
          <button
            type="button"
            onClick={() => onToggleFavorite(track.id)}
            aria-label={track.favorite ? `Remove ${track.title} from favorites` : `Add ${track.title} to favorites`}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
          >
            <Heart
              className="w-[18px] h-[18px]"
              style={track.favorite ? { color: 'var(--vybe-accent)', fill: 'var(--vybe-accent)' } : undefined}
            />
          </button>

          {/* Mobile Play/Pause + Next */}
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[var(--vybe-text)] focus-visible:outline-none"
          >
            {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label="Next track"
            className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[var(--vybe-text-secondary)] focus-visible:outline-none"
          >
            <SkipForward className="w-[18px] h-[18px] fill-current" />
          </button>

          {/* Desktop Volume + Expand */}
          <div className="hidden lg:flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              className="p-2 rounded-full text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-[18px] h-[18px]" />
              ) : (
                <Volume2 className="w-[18px] h-[18px]" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={isMuted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number.parseFloat(e.target.value))}
              aria-label="Volume"
              className="vybe-slider w-20 h-4"
              style={{
                backgroundImage: `linear-gradient(to right, var(--vybe-accent) 0%, var(--vybe-accent) ${(isMuted ? 0 : volume) * 100}%, var(--vybe-surface-hover) ${(isMuted ? 0 : volume) * 100}%, var(--vybe-surface-hover) 100%)`,
                backgroundSize: '100% 4px',
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'center',
              }}
            />
            <button
              type="button"
              onClick={onOpenNowPlaying}
              aria-label="Expand full screen player"
              className="p-2 rounded-full text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
