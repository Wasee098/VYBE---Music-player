import { memo, useMemo } from 'react';
import { FolderPlus, Pause, Play, TrendingUp, Upload, Film } from 'lucide-react';
import type { AudioTrack, HistoryEntry, Playlist, VideoItem } from '../types/media';
import { formatTime } from '../utils/audioMath';
import { formatPlayCount, getOftenPlayedTracks } from '../utils/playCount';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';

interface HomeViewProps {
  tracks: AudioTrack[];
  videos: VideoItem[];
  playlists: Playlist[];
  history: HistoryEntry[];
  currentTrackId: string | null;
  isPlaying: boolean;
  showFormat: boolean;
  enableHoverScale?: boolean;
  showVideoThumbnails?: boolean;
  onPlayTrack: (trackId: string, queue?: string[], context?: { label: string; name: string }) => void;
  onOpenVideo: (videoId: string) => void;
  onToggleFavorite: (trackId: string) => void;
  onAddToQueue: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onEditMetadata: (track: AudioTrack) => void;
  onDeleteTrack: (trackId: string) => void;
  onImportAudio: () => void;
  onScanFolder: () => void;
  onOpenPlaylist: (playlistId: string) => void;
  onGoToVideos: () => void;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export const HomeView = memo(function HomeView({
  tracks,
  videos,
  playlists,
  history,
  currentTrackId,
  isPlaying,
  showFormat,
  enableHoverScale = true,
  showVideoThumbnails = true,
  onPlayTrack,
  onOpenVideo,
  onToggleFavorite,
  onAddToQueue,
  onAddToPlaylist,
  onEditMetadata,
  onDeleteTrack,
  onImportAudio,
  onScanFolder,
  onOpenPlaylist,
  onGoToVideos,
}: HomeViewProps) {
  const { recentTracks, quickPick, oftenPlayed, favorites, allIds } = useMemo(() => {
    const trackMap = new Map(tracks.map((t) => [t.id, t]));
    const seen = new Set<string>();
    const recent: AudioTrack[] = [];
    for (const h of history) {
      if (seen.has(h.trackId)) continue;
      const found = trackMap.get(h.trackId);
      if (found) {
        seen.add(h.trackId);
        recent.push(found);
        if (recent.length >= 6) break;
      }
    }
    return {
      recentTracks: recent,
      quickPick: recent.length >= 2 ? recent : tracks.slice(0, 6),
      oftenPlayed: getOftenPlayedTracks(tracks, 6),
      favorites: tracks.filter((t) => t.favorite),
      allIds: tracks.map((t) => t.id),
    };
  }, [tracks, history]);

  const greeting = useMemo(() => getGreeting(), []);

  return (
    <div className="space-y-9">
      {/* Header Greeting & Quick Import Action */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--vybe-text-muted)] mb-1">
            Offline local library · {tracks.length} audio · {videos.length} video
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--vybe-text)]">
            {greeting}
          </h1>
        </div>
        <div className="flex items-center gap-2.5 lg:hidden">
          <button
            type="button"
            onClick={onImportAudio}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap"
            style={{
              backgroundColor: 'var(--vybe-accent)',
              color: 'var(--vybe-accent-fg)',
            }}
          >
            <Upload className="w-4 h-4" />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={onScanFolder}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium vybe-elevated text-[var(--vybe-text)] whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4" />
            <span>Scan Folder</span>
          </button>
        </div>
      </header>

      {/* Empty Library State */}
      {tracks.length === 0 ? (
        <section className="rounded-2xl vybe-surface border vybe-border p-10 text-center space-y-4">
          <h2 className="text-xl font-bold text-[var(--vybe-text)]">Your offline library is empty</h2>
          <p className="text-sm text-[var(--vybe-text-secondary)] max-w-md mx-auto">
            Import MP3, WAV, FLAC, or AAC files from your device, or scan an entire local music folder. Everything stays privately on your device.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onImportAudio}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold"
              style={{
                backgroundColor: 'var(--vybe-accent)',
                color: 'var(--vybe-accent-fg)',
              }}
            >
              Import Audio Files
            </button>
            <button
              type="button"
              onClick={onScanFolder}
              className="px-5 py-2.5 rounded-xl text-sm font-medium vybe-elevated text-[var(--vybe-text)]"
            >
              Scan Music Folder
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Quick Play 2/3-Column Grid (Spotify-inspired rounded horizontal cards) */}
          <section aria-label="Quick play" className="grid grid-cols-2 xl:grid-cols-3 gap-2.5 sm:gap-3">
            {quickPick.map((track) => {
              const active = currentTrackId === track.id;
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => onPlayTrack(track.id, allIds)}
                  className="group flex items-center gap-2.5 sm:gap-3.5 rounded-xl overflow-hidden vybe-surface hover:bg-[var(--vybe-surface-elevated)] border vybe-border transition-colors duration-150 pr-2.5 sm:pr-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
                >
                  <ArtworkImage
                    src={track.artworkUrl}
                    alt={track.album}
                    fallbackTitle={track.title}
                    className="w-13 h-13 sm:w-16 sm:h-16 shrink-0"
                    eager
                  />
                  <div className="min-w-0 flex-1 py-1.5 sm:py-2">
                    <p
                      className={`text-xs sm:text-sm font-semibold truncate ${
                        active ? 'text-[var(--vybe-accent)]' : 'text-[var(--vybe-text)]'
                      }`}
                    >
                      {track.title}
                    </p>
                    <p className="hidden sm:block text-xs text-[var(--vybe-text-secondary)] truncate mt-0.5">
                      {track.artist}
                    </p>
                  </div>
                  <span
                    className={`hidden sm:flex w-9 h-9 rounded-full items-center justify-center shrink-0 transition-opacity duration-150 ${
                      active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                    style={{
                      backgroundColor: 'var(--vybe-accent)',
                      color: 'var(--vybe-accent-fg)',
                    }}
                    aria-hidden="true"
                  >
                    {active && isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </span>
                </button>
              );
            })}

            {quickPick.length === 5 && (
              <button
                type="button"
                onClick={() => onOpenPlaylist('smart-favorites')}
                className="group flex items-center gap-2.5 sm:gap-3.5 rounded-xl overflow-hidden vybe-surface hover:bg-[var(--vybe-surface-elevated)] border vybe-border transition-colors duration-150 pr-2.5 sm:pr-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
              >
                <div
                  className="w-13 h-13 sm:w-16 sm:h-16 shrink-0 flex items-center justify-center"
                  style={{ backgroundColor: 'var(--vybe-accent-soft)', color: 'var(--vybe-accent)' }}
                >
                  <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current ml-0.5" />
                </div>
                <div className="min-w-0 flex-1 py-1.5 sm:py-2">
                  <p className="text-xs sm:text-sm font-semibold text-[var(--vybe-text)] truncate">
                    Favorites
                  </p>
                  <p className="hidden sm:block text-xs text-[var(--vybe-text-secondary)] truncate mt-0.5 tabular-nums">
                    {favorites.length} {favorites.length === 1 ? 'track' : 'tracks'}
                  </p>
                </div>
              </button>
            )}
          </section>

          {/* Local Albums & Artwork Shelf */}
          <section aria-labelledby="shelf-heading" className="space-y-4">
            <div className="flex items-end justify-between">
              <h2 id="shelf-heading" className="text-xl font-bold tracking-tight text-[var(--vybe-text)]">
                Jump back in
              </h2>
              {favorites.length > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenPlaylist('smart-favorites')}
                  className="text-xs font-semibold text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] transition-colors"
                >
                  Open favorites ({favorites.length})
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {tracks.slice(0, 5).map((track) => {
                const active = currentTrackId === track.id;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => onPlayTrack(track.id, allIds)}
                    className="group p-3 rounded-2xl vybe-surface hover:bg-[var(--vybe-surface-elevated)] border vybe-border transition-colors duration-150 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
                  >
                    <div className="relative aspect-square w-full rounded-xl overflow-hidden mb-3">
                      <ArtworkImage
                        src={track.artworkUrl}
                        alt={track.album}
                        fallbackTitle={track.title}
                        className={`w-full h-full ${
                          enableHoverScale ? 'transition-transform duration-200 group-hover:scale-[1.03]' : ''
                        }`}
                        eager
                      />
                      <span
                        className={`absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full flex items-center justify-center shadow-lg transition-all duration-200 ${
                          active
                            ? 'opacity-100 translate-y-0'
                            : 'opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0'
                        }`}
                        style={{
                          backgroundColor: 'var(--vybe-accent)',
                          color: 'var(--vybe-accent-fg)',
                        }}
                        aria-hidden="true"
                      >
                        {active && isPlaying ? (
                          <Pause className="w-4 h-4 fill-current" />
                        ) : (
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        )}
                      </span>
                    </div>
                    <p
                      className={`text-sm font-semibold truncate ${
                        active ? 'text-[var(--vybe-accent)]' : 'text-[var(--vybe-text)]'
                      }`}
                    >
                      {track.title}
                    </p>
                    <p className="text-xs text-[var(--vybe-text-secondary)] truncate mt-0.5">
                      {track.artist} · {formatTime(track.duration)}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Often Played Ranked Section */}
          <section aria-labelledby="often-played-heading" className="space-y-3" data-testid="often-played-section">
            <div className="flex items-end justify-between gap-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-[var(--vybe-accent)] shrink-0" />
                <h2 id="often-played-heading" className="text-xl font-bold tracking-tight text-[var(--vybe-text)]">
                  Often Played
                </h2>
              </div>
              {oftenPlayed.length > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenPlaylist('smart-most')}
                  className="text-xs font-semibold text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] transition-colors whitespace-nowrap"
                >
                  View all ({oftenPlayed.length})
                </button>
              )}
            </div>

            {oftenPlayed.length === 0 ? (
              <div className="rounded-2xl vybe-surface border vybe-border px-5 py-6 text-center space-y-1.5">
                <p className="text-sm font-medium text-[var(--vybe-text)]">
                  No listening rankings yet
                </p>
                <p className="text-xs text-[var(--vybe-text-secondary)] max-w-md mx-auto">
                  Play a song for at least 30 seconds (or half of a shorter track) to build your Often Played rankings locally.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {oftenPlayed.map((track, idx) => {
                  const active = currentTrackId === track.id;
                  const oftenQueue = oftenPlayed.map((t) => t.id);
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() =>
                        onPlayTrack(track.id, oftenQueue, {
                          label: 'PLAYING FROM',
                          name: 'Often Played',
                        })
                      }
                      className="group flex items-center gap-3 p-2.5 rounded-xl vybe-surface hover:bg-[var(--vybe-surface-elevated)] border vybe-border transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
                    >
                      <span
                        className={`w-6 text-center text-sm font-bold font-mono-num shrink-0 ${
                          idx === 0 ? 'text-[var(--vybe-accent)]' : 'text-[var(--vybe-text-muted)]'
                        }`}
                      >
                        #{idx + 1}
                      </span>
                      <ArtworkImage
                        src={track.artworkUrl}
                        alt={track.album}
                        fallbackTitle={track.title}
                        className="w-11 h-11 rounded-lg shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-sm font-semibold truncate ${
                            active ? 'text-[var(--vybe-accent)]' : 'text-[var(--vybe-text)]'
                          }`}
                        >
                          {track.title}
                        </p>
                        <p className="text-xs text-[var(--vybe-text-secondary)] truncate">
                          {track.artist}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono-num text-[var(--vybe-text-muted)] shrink-0 pr-1">
                        {formatPlayCount(track.playCount)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Local Video Feature & Track List Split */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <section aria-labelledby="tracks-heading" className="xl:col-span-7 space-y-3">
              <div className="flex items-end justify-between">
                <h2 id="tracks-heading" className="text-xl font-bold tracking-tight text-[var(--vybe-text)]">
                  Recently added &amp; played
                </h2>
                <span className="text-xs font-mono-num text-[var(--vybe-text-muted)]">
                  {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
                </span>
              </div>
              <div className="rounded-2xl vybe-surface border vybe-border p-2 divide-y divide-transparent">
                {(recentTracks.length ? recentTracks : tracks).slice(0, 5).map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={idx}
                    isCurrent={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    showFormat={showFormat}
                    playlists={playlists}
                    onPlay={() => onPlayTrack(track.id, allIds)}
                    onToggleFavorite={() => onToggleFavorite(track.id)}
                    onAddToQueue={() => onAddToQueue(track.id)}
                    onAddToPlaylist={(pid) => onAddToPlaylist(track.id, pid)}
                    onEditMetadata={() => onEditMetadata(track)}
                    onDelete={() => onDeleteTrack(track.id)}
                  />
                ))}
              </div>
            </section>

            {/* Offline Video Spotlight */}
            <section aria-labelledby="video-spotlight-heading" className="xl:col-span-5 space-y-3">
              <div className="flex items-end justify-between">
                <h2 id="video-spotlight-heading" className="text-xl font-bold tracking-tight text-[var(--vybe-text)]">
                  Offline video player
                </h2>
                <button
                  type="button"
                  onClick={onGoToVideos}
                  className="text-xs font-semibold text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] transition-colors"
                >
                  View all ({videos.length})
                </button>
              </div>

              {videos[0] ? (
                <button
                  type="button"
                  onClick={() => onOpenVideo(videos[0].id)}
                  className="group w-full rounded-2xl vybe-surface border vybe-border overflow-hidden text-left transition-colors hover:bg-[var(--vybe-surface-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
                >
                  <div className="relative aspect-video w-full overflow-hidden">
                    <ArtworkImage
                      src={videos[0].posterUrl}
                      alt={videos[0].title}
                      isVideo
                      disableImage={!showVideoThumbnails}
                      className={`w-full h-full ${
                        enableHoverScale ? 'transition-transform duration-200 group-hover:scale-[1.03]' : ''
                      }`}
                      eager
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent flex items-end p-4">
                      <div className="flex items-center justify-between w-full gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">
                            {videos[0].title}
                          </p>
                          <p className="text-xs text-white/75 mt-0.5 tabular-nums">
                            {videos[0].format} · {formatTime(videos[0].duration)} · Subtitles ready
                          </p>
                        </div>
                        <span
                          className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-lg"
                          style={{
                            backgroundColor: 'var(--vybe-accent)',
                            color: 'var(--vybe-accent-fg)',
                          }}
                          aria-hidden="true"
                        >
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
              ) : (
                <div className="rounded-2xl vybe-surface border vybe-border p-8 text-center space-y-2">
                  <Film className="w-8 h-8 mx-auto text-[var(--vybe-text-muted)]" />
                  <p className="text-sm font-medium text-[var(--vybe-text)]">No local videos yet</p>
                  <p className="text-xs text-[var(--vybe-text-secondary)]">
                    Import MP4, MOV, MKV, or AVI files in your Library.
                  </p>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
});
