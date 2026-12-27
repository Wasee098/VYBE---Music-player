import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Captions,
  Heart,
  ListVideo,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  SubtitleColor,
  SubtitleSize,
  VideoItem,
  VideoSettings,
} from '../types/media';
import { formatTime, parseSubtitles } from '../utils/audioMath';
import {
  findActiveSubtitleWithOffset,
  formatResolution,
  getNextVideoIndex,
  getPreviousVideoIndex,
  VIDEO_SPEEDS,
} from '../utils/videoUtils';
import { getMediaBlob } from '../platform/storageBridge';
import { ArtworkImage } from './ArtworkImage';

interface VideoPlayerModalProps {
  video: VideoItem;
  playlist: VideoItem[];
  settings: VideoSettings;
  onUpdateSettings: (next: VideoSettings) => void;
  onClose: () => void;
  onSelectVideo: (videoId: string) => void;
  onReorderQueue: (fromIdx: number, toIdx: number) => void;
  onToggleFavorite: (videoId: string) => void;
  onUpdatePosition: (videoId: string, pos: number) => void;
  onUpdateSubtitle: (videoId: string, text: string, name: string) => void;
  onUpdateSubtitleOffset: (videoId: string, offsetSec: number) => void;
  onImportVideo: () => void;
  enableBlur?: boolean;
  showThumbnails?: boolean;
}

const SUBTITLE_COLORS: Array<{ hex: SubtitleColor; label: string }> = [
  { hex: '#FFFFFF', label: 'White' },
  { hex: '#FACC15', label: 'Yellow' },
  { hex: '#4ADE80', label: 'Green' },
  { hex: '#38BDF8', label: 'Cyan' },
];

const SUBTITLE_SIZES: Array<{ id: SubtitleSize; label: string; className: string }> = [
  { id: 'small', label: 'Small', className: 'text-xs sm:text-sm' },
  { id: 'medium', label: 'Medium', className: 'text-sm sm:text-lg' },
  { id: 'large', label: 'Large', className: 'text-base sm:text-2xl' },
];

export function VideoPlayerModal({
  video,
  playlist,
  settings,
  onUpdateSettings,
  onClose,
  onSelectVideo,
  onReorderQueue,
  onToggleFavorite,
  onUpdatePosition,
  onUpdateSubtitle,
  onUpdateSubtitleOffset,
  onImportVideo,
  enableBlur = true,
  showThumbnails = true,
}: VideoPlayerModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const subInputRef = useRef<HTMLInputElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const lastSavedPosRef = useRef<number>(0);
  const durationRef = useRef<number>(video.duration || 0);
  const onUpdatePositionRef = useRef(onUpdatePosition);
  onUpdatePositionRef.current = onUpdatePosition;

  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(video.lastPosition || 0);
  const [duration, setDuration] = useState(video.duration || 0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [hoveringControls, setHoveringControls] = useState(false);
  const [subMenuOpen, setSubMenuOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(true);
  const [audioTracksInfo, setAudioTracksInfo] = useState<
    Array<{ id: string; label: string; enabled: boolean }>
  >([]);
  const [notice, setNotice] = useState('');

  const showNotice = useCallback((msg: string, ms = 3000) => {
    setNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(''), ms);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const currentIdx = useMemo(
    () => Math.max(0, playlist.findIndex((p) => p.id === video.id)),
    [playlist, video.id]
  );

  const cues = useMemo(() => parseSubtitles(video.subtitleText ?? ''), [video.subtitleText]);
  const subtitleOffset = video.subtitleOffset ?? 0;
  const activeSubtitle = settings.subtitleStyle.enabled
    ? findActiveSubtitleWithOffset(cues, currentTime, subtitleOffset)
    : '';
  const sizeClass =
    SUBTITLE_SIZES.find((s) => s.id === settings.subtitleStyle.size)?.className ??
    'text-sm sm:text-lg';

  // Auto-hide controls after 3s of inactivity while playing
  const wakeControls = useCallback(() => {
    setControlsVisible((v) => (v ? v : true));
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (isPlaying && !hoveringControls && !subMenuOpen) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 3000);
    }
  }, [isPlaying, hoveringControls, subMenuOpen]);

  useEffect(() => {
    wakeControls();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [isPlaying, hoveringControls, subMenuOpen, wakeControls]);

  // Keep duration ref fresh without retriggering unmount cleanup
  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  // Load IndexedDB Blob via streaming object URL (never buffers whole file into JS RAM)
  useEffect(() => {
    let createdUrl: string | null = null;
    let active = true;

    setLoading(true);
    setIsPlaying(false);
    setCurrentTime(video.lastPosition || 0);
    setDuration(video.duration || 0);
    durationRef.current = video.duration || 0;
    lastSavedPosRef.current = video.lastPosition || 0;
    setAudioTracksInfo([]);

    (async () => {
      const blob = await getMediaBlob(video.id);
      if (blob && active) {
        createdUrl = URL.createObjectURL(blob);
        setMediaUrl(createdUrl);
      } else if (video.nativeUri && active) {
        try {
          const { convertNativeMediaUri } = await import('../platform/nativeFolderScanner');
          const nativeSrc = convertNativeMediaUri(video.nativeUri);
          if (active) {
            setMediaUrl(nativeSrc);
          }
        } catch {
          if (active) setMediaUrl(null);
        }
      } else if (active) {
        setMediaUrl(null);
      }
      if (active) setLoading(false);
    })();

    return () => {
      active = false;
      const el = videoRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [video.id, video.nativeUri]);

  // Sync playback rate, volume, mute into video element
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.playbackRate = settings.playbackRate;
    el.volume = Math.max(0, Math.min(1, settings.volume));
    el.muted = settings.muted;
  }, [settings.playbackRate, settings.volume, settings.muted, mediaUrl]);

  // Persist current playback position ONLY on video switch / player unmount (no render loop!)
  useEffect(() => {
    const vid = video.id;
    return () => {
      const pos = lastSavedPosRef.current;
      const dur = durationRef.current;
      if (pos > 1.5 && dur > 0 && pos < dur - 1.5) {
        onUpdatePositionRef.current(vid, pos);
      }
    };
  }, [video.id]);

  // Listen to browser fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlay = useCallback(async () => {
    const el = videoRef.current;
    if (!el || !mediaUrl) return;
    if (!el.paused) {
      el.pause();
      setIsPlaying(false);
      if (el.currentTime > 1.5 && duration > 0 && el.currentTime < duration - 1.5) {
        onUpdatePosition(video.id, el.currentTime);
      }
    } else {
      try {
        await el.play();
        setIsPlaying(true);
      } catch {
        showNotice('This video codec may require native playback support.');
      }
    }
  }, [mediaUrl, duration, video.id, onUpdatePosition, showNotice]);

  const handleSeek = useCallback(
    (t: number) => {
      const max = duration || 0;
      const clamped = Math.max(0, max > 0 ? Math.min(t, max) : t);
      setCurrentTime(clamped);
      lastSavedPosRef.current = clamped;
      if (videoRef.current) videoRef.current.currentTime = clamped;
    },
    [duration]
  );

  const handleVolumeChange = useCallback(
    (val: number) => {
      const clamped = Math.max(0, Math.min(1, val));
      onUpdateSettings({
        ...settings,
        volume: clamped,
        muted: clamped === 0 ? true : false,
      });
    },
    [settings, onUpdateSettings]
  );

  const toggleMute = useCallback(() => {
    onUpdateSettings({ ...settings, muted: !settings.muted });
  }, [settings, onUpdateSettings]);

  const handleFullscreen = useCallback(async () => {
    const target = containerRef.current;
    if (!target) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await target.requestFullscreen();
    } catch {
      showNotice('Fullscreen is restricted in this browser frame.');
    }
  }, [showNotice]);

  const handlePiP = useCallback(async () => {
    const el = videoRef.current;
    if (!el || !('requestPictureInPicture' in el) || !mediaUrl) {
      showNotice('Picture-in-Picture is not supported for this video.');
      return;
    }
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await el.requestPictureInPicture();
    } catch {
      showNotice('Picture-in-Picture could not start.');
    }
  }, [mediaUrl, showNotice]);

  const handleNext = useCallback(() => {
    if (playlist.length === 0) return;
    const nextIdx = getNextVideoIndex(
      currentIdx,
      playlist.length,
      settings.repeat,
      settings.shuffle
    );
    if (nextIdx >= 0 && playlist[nextIdx]) {
      onSelectVideo(playlist[nextIdx].id);
    }
  }, [playlist, currentIdx, settings.repeat, settings.shuffle, onSelectVideo]);

  const handlePrevious = useCallback(() => {
    if (currentTime > 3) {
      handleSeek(0);
      return;
    }
    if (playlist.length === 0) return;
    const prevIdx = getPreviousVideoIndex(currentIdx, playlist.length, settings.repeat);
    if (prevIdx >= 0 && playlist[prevIdx]) {
      onSelectVideo(playlist[prevIdx].id);
    }
  }, [currentTime, handleSeek, playlist, currentIdx, settings.repeat, onSelectVideo]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;

      wakeControls();
      switch (e.key) {
        case ' ':
          e.preventDefault();
          e.stopPropagation();
          void togglePlay();
          break;
        case 'k':
        case 'K':
          e.preventDefault();
          void togglePlay();
          break;
        case 'ArrowRight':
          e.preventDefault();
          handleSeek(currentTime + 5);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          handleSeek(currentTime - 5);
          break;
        case 'l':
        case 'L':
          e.preventDefault();
          handleSeek(currentTime + 10);
          break;
        case 'j':
        case 'J':
          e.preventDefault();
          handleSeek(currentTime - 10);
          break;
        case 'ArrowUp':
          e.preventDefault();
          handleVolumeChange(settings.volume + 0.05);
          break;
        case 'ArrowDown':
          e.preventDefault();
          handleVolumeChange(settings.volume - 0.05);
          break;
        case 'm':
        case 'M':
          e.preventDefault();
          toggleMute();
          break;
        case 'f':
        case 'F':
          e.preventDefault();
          void handleFullscreen();
          break;
        case 'c':
        case 'C':
          e.preventDefault();
          onUpdateSettings({
            ...settings,
            subtitleStyle: {
              ...settings.subtitleStyle,
              enabled: !settings.subtitleStyle.enabled,
            },
          });
          break;
        case 'n':
        case 'N':
          e.preventDefault();
          handleNext();
          break;
        case 'p':
        case 'P':
          e.preventDefault();
          handlePrevious();
          break;
        case 'Escape':
          if (subMenuOpen) {
            e.preventDefault();
            setSubMenuOpen(false);
          } else if (!document.fullscreenElement) {
            onClose();
          }
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    wakeControls,
    togglePlay,
    handleSeek,
    currentTime,
    handleVolumeChange,
    settings,
    onUpdateSettings,
    toggleMute,
    handleFullscreen,
    handleNext,
    handlePrevious,
    subMenuOpen,
    onClose,
  ]);

  const handleSubtitleFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateSubtitle(video.id, reader.result, file.name);
        onUpdateSettings({
          ...settings,
          subtitleStyle: { ...settings.subtitleStyle, enabled: true },
        });
        showNotice(`Loaded subtitles: ${file.name}`);
      }
    };
    reader.readAsText(file);
  };

  const handleVideoLoaded = () => {
    const el = videoRef.current as (HTMLVideoElement & {
      audioTracks?: {
        length: number;
        [index: number]: { id: string; label: string; enabled: boolean };
      };
    }) | null;
    if (!el) return;
    if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
    el.playbackRate = settings.playbackRate;
    el.volume = Math.max(0, Math.min(1, settings.volume));
    el.muted = settings.muted;

    if (video.lastPosition > 1.5 && video.lastPosition < el.duration - 2) {
      el.currentTime = video.lastPosition;
      setCurrentTime(video.lastPosition);
      showNotice(`Resumed from ${formatTime(video.lastPosition)}`, 2200);
    }

    if (el.audioTracks && el.audioTracks.length > 0) {
      const tracks = [];
      for (let i = 0; i < el.audioTracks.length; i += 1) {
        const t = el.audioTracks[i];
        tracks.push({
          id: t.id || String(i),
          label: t.label || `Audio ${i + 1}`,
          enabled: t.enabled,
        });
      }
      setAudioTracksInfo(tracks);
    }
  };

  const handleTimeUpdate = (el: HTMLVideoElement) => {
    const t = el.currentTime;
    setCurrentTime(t);
    if (Math.abs(t - lastSavedPosRef.current) >= 3) {
      lastSavedPosRef.current = t;
      if (t > 1.5 && duration > 0 && t < duration - 1.5) {
        onUpdatePosition(video.id, t);
      }
    }
  };

  const switchAudioTrack = (trackIndex: number) => {
    const el = videoRef.current as (HTMLVideoElement & {
      audioTracks?: { length: number; [index: number]: { enabled: boolean } };
    }) | null;
    if (!el?.audioTracks) return;
    for (let i = 0; i < el.audioTracks.length; i += 1) {
      el.audioTracks[i].enabled = i === trackIndex;
    }
    setAudioTracksInfo((prev) =>
      prev.map((t, idx) => ({ ...t, enabled: idx === trackIndex }))
    );
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const volDisplay = settings.muted ? 0 : settings.volume;
  const resolution = formatResolution(video.width, video.height);
  const showChrome = controlsVisible || !isPlaying || subMenuOpen;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Video player: ${video.title}`}
      data-video-playing={isPlaying ? 'true' : 'false'}
      data-controls-visible={showChrome ? 'true' : 'false'}
      className="fixed inset-0 z-50 bg-black text-white flex flex-col lg:flex-row overflow-hidden"
    >
      {/* Left/Main AMOLED Video Theater */}
      <div
        ref={containerRef}
        onMouseMove={wakeControls}
        onClick={wakeControls}
        className={`flex-1 flex flex-col min-w-0 bg-black relative ${
          showChrome ? '' : 'cursor-none'
        }`}
      >
        {/* Top Overlay */}
        <div
          onMouseEnter={() => setHoveringControls(true)}
          onMouseLeave={() => setHoveringControls(false)}
          className={`absolute top-0 left-0 right-0 flex items-center justify-between px-4 sm:px-6 py-4 bg-gradient-to-b from-black/90 via-black/45 to-transparent z-20 transition-opacity duration-200 ${
            showChrome ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="min-w-0 pr-3">
            <h2 className="text-sm sm:text-base font-bold truncate">{video.title}</h2>
            <p className="text-xs text-white/65 truncate tabular-nums">
              {video.format}
              {resolution ? ` · ${resolution}` : ''}
              {' · '}
              {video.folder}
              {video.subtitleName ? ` · CC: ${video.subtitleName}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onToggleFavorite(video.id)}
              aria-label={video.favorite ? 'Remove video from favorites' : 'Add video to favorites'}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors"
            >
              <Heart
                className="w-4 h-4"
                style={
                  video.favorite
                    ? { color: 'var(--vybe-accent)', fill: 'var(--vybe-accent)' }
                    : undefined
                }
              />
            </button>
            <button
              type="button"
              onClick={() => setQueueOpen((q) => !q)}
              aria-label="Toggle video playlist panel"
              aria-pressed={queueOpen}
              className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/20 transition-colors"
            >
              <ListVideo className="w-3.5 h-3.5" />
              <span>Queue</span>
            </button>
            <button
              type="button"
              onClick={onImportVideo}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/20 transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Open</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close video player"
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Video Viewport */}
        <div
          className="flex-1 relative flex items-center justify-center overflow-hidden bg-black"
          onDoubleClick={() => void handleFullscreen()}
        >
          {loading ? (
            <p className="text-sm text-white/70">Loading local video...</p>
          ) : mediaUrl ? (
            <video
              ref={videoRef}
              data-testid="video-element"
              src={mediaUrl}
              poster={showThumbnails ? video.posterUrl : undefined}
              preload="metadata"
              playsInline
              onClick={() => void togglePlay()}
              onLoadedMetadata={handleVideoLoaded}
              onTimeUpdate={(e) => handleTimeUpdate(e.currentTarget)}
              onPlay={() => setIsPlaying(true)}
              onPause={() => {
                setIsPlaying(false);
                const el = videoRef.current;
                if (el && el.currentTime > 1.5 && duration > 0 && el.currentTime < duration - 1.5) {
                  lastSavedPosRef.current = el.currentTime;
                  onUpdatePosition(video.id, el.currentTime);
                }
              }}
              onEnded={() => {
                setIsPlaying(false);
                lastSavedPosRef.current = 0;
                onUpdatePosition(video.id, 0);
                if (settings.repeat === 'one' && videoRef.current) {
                  videoRef.current.currentTime = 0;
                  void videoRef.current.play().catch(() => {});
                } else {
                  handleNext();
                }
              }}
              onError={() => {
                setIsPlaying(false);
                showNotice(
                  'Browser could not decode this video format. Try MP4/WebM or native playback.',
                  4500
                );
              }}
              className="w-full h-full object-contain cursor-pointer"
            />
          ) : (
            <div className="text-center p-8 space-y-3 text-white/75 max-w-sm">
              <p className="text-sm font-semibold text-white">
                Video file is missing from local storage
              </p>
              <p className="text-xs text-white/65">
                It may have been cleared or moved. Re-import the video file from your device to
                resume playback.
              </p>
              <button
                type="button"
                onClick={onImportVideo}
                className="px-4 py-2 rounded-xl text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--vybe-accent)',
                  color: 'var(--vybe-accent-fg)',
                }}
              >
                Import Local Video
              </button>
            </div>
          )}

          {/* Subtitle Overlay */}
          {activeSubtitle && (
            <div
              data-testid="subtitle-overlay"
              className={`absolute left-1/2 -translate-x-1/2 z-10 max-w-[88%] px-4 py-1.5 rounded-lg font-medium text-center leading-snug pointer-events-none whitespace-pre-line ${sizeClass} ${
                enableBlur ? 'bg-black/75 backdrop-blur-sm' : 'bg-black/90'
              } ${showChrome ? 'bottom-28 sm:bottom-32' : 'bottom-8'}`}
              style={{ color: settings.subtitleStyle.color }}
            >
              {activeSubtitle}
            </div>
          )}

          {/* Ephemeral status notice */}
          {notice && (
            <div className="absolute top-16 left-1/2 -translate-x-1/2 px-4 py-2 rounded-xl bg-black/85 border border-white/15 text-xs text-white shadow-xl pointer-events-none z-30">
              {notice}
            </div>
          )}

          {/* Subtitle Customization & Sync Popover */}
          {subMenuOpen && (
            <div
              role="dialog"
              aria-label="Subtitle settings"
              onMouseEnter={() => setHoveringControls(true)}
              onMouseLeave={() => setHoveringControls(false)}
              className="absolute right-4 sm:right-6 bottom-28 z-30 w-72 rounded-2xl bg-zinc-950/95 border border-white/15 p-4 shadow-2xl space-y-4 text-xs"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">Subtitles</h3>
                <button
                  type="button"
                  onClick={() => setSubMenuOpen(false)}
                  aria-label="Close subtitle settings"
                  className="p-1 rounded-lg hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-white/75 truncate">
                  {video.subtitleName || 'No file loaded'}
                </span>
                <button
                  type="button"
                  onClick={() => subInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-medium shrink-0"
                >
                  Import .SRT / .VTT
                </button>
              </div>

              <label className="flex items-center justify-between">
                <span className="text-white/80">Show subtitles</span>
                <input
                  type="checkbox"
                  checked={settings.subtitleStyle.enabled}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      subtitleStyle: { ...settings.subtitleStyle, enabled: e.target.checked },
                    })
                  }
                  className="w-4 h-4 accent-[var(--vybe-accent)]"
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-white/80">Sync offset</span>
                  <span className="font-mono-num text-white">
                    {subtitleOffset >= 0 ? `+${subtitleOffset.toFixed(1)}s` : `${subtitleOffset.toFixed(1)}s`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-10}
                  max={10}
                  step={0.5}
                  value={subtitleOffset}
                  onChange={(e) =>
                    onUpdateSubtitleOffset(video.id, Number.parseFloat(e.target.value))
                  }
                  aria-label="Subtitle sync offset"
                  className="vybe-slider w-full h-4"
                  style={{
                    backgroundImage:
                      'linear-gradient(to right, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.22) 100%)',
                    backgroundSize: '100% 4px',
                    backgroundRepeat: 'no-repeat',
                    backgroundPosition: 'center',
                  }}
                />
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSubtitleOffset(video.id, Math.max(-10, +(subtitleOffset - 0.5).toFixed(1)))
                    }
                    className="flex-1 py-1 rounded-lg bg-white/10 hover:bg-white/20 font-mono-num"
                  >
                    -0.5s
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSubtitleOffset(video.id, 0)}
                    className="flex-1 py-1 rounded-lg bg-white/10 hover:bg-white/20"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSubtitleOffset(video.id, Math.min(10, +(subtitleOffset + 0.5).toFixed(1)))
                    }
                    className="flex-1 py-1 rounded-lg bg-white/10 hover:bg-white/20 font-mono-num"
                  >
                    +0.5s
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-white/80">Size</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {SUBTITLE_SIZES.map((s) => {
                    const active = settings.subtitleStyle.size === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            subtitleStyle: { ...settings.subtitleStyle, size: s.id },
                          })
                        }
                        className={`py-1.5 rounded-lg font-medium ${
                          active ? 'bg-white text-black' : 'bg-white/10 text-white/80 hover:bg-white/20'
                        }`}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-white/80">Color</span>
                <div className="flex items-center gap-2">
                  {SUBTITLE_COLORS.map((c) => {
                    const active = settings.subtitleStyle.color === c.hex;
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        aria-label={`Subtitle color ${c.label}`}
                        aria-pressed={active}
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            subtitleStyle: { ...settings.subtitleStyle, color: c.hex },
                          })
                        }
                        className={`w-7 h-7 rounded-full border-2 transition-transform ${
                          active ? 'border-white scale-110' : 'border-white/25'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Controls Overlay */}
        <div
          onMouseEnter={() => setHoveringControls(true)}
          onMouseLeave={() => setHoveringControls(false)}
          className={`absolute bottom-0 left-0 right-0 px-4 sm:px-6 pt-8 pb-4 bg-gradient-to-t from-black/95 via-black/75 to-transparent space-y-3 z-20 transition-opacity duration-200 ${
            showChrome ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Seek Bar */}
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono-num text-white/80 w-11 text-right">
              {formatTime(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={duration || 1}
              step={0.1}
              value={Math.min(currentTime, duration || 1)}
              disabled={!mediaUrl}
              onChange={(e) => handleSeek(Number.parseFloat(e.target.value))}
              aria-label="Seek video position"
              className="vybe-slider flex-1 h-4 disabled:opacity-40"
              style={{
                backgroundImage: `linear-gradient(to right, var(--vybe-accent) 0%, var(--vybe-accent) ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%, rgba(255,255,255,0.22) 100%)`,
                backgroundSize: '100% 4px',
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'center',
              }}
            />
            <span className="text-xs font-mono-num text-white/80 w-11">
              {formatTime(duration)}
            </span>
          </div>

          {/* Transport + Utility Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={handlePrevious}
                disabled={playlist.length <= 1 && currentTime <= 3}
                aria-label="Previous video"
                className="p-2 rounded-full text-white/85 hover:text-white hover:bg-white/10 disabled:opacity-35"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>

              <button
                type="button"
                disabled={!mediaUrl}
                onClick={() => void togglePlay()}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-10 h-10 rounded-full flex items-center justify-center disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--vybe-accent)',
                  color: 'var(--vybe-accent-fg)',
                }}
              >
                {isPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={handleNext}
                disabled={playlist.length <= 1}
                aria-label="Next video"
                className="p-2 rounded-full text-white/85 hover:text-white hover:bg-white/10 disabled:opacity-35"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, shuffle: !settings.shuffle })}
                aria-label="Toggle video shuffle"
                aria-pressed={settings.shuffle}
                className={`p-2 rounded-full transition-colors ${
                  settings.shuffle
                    ? 'text-[var(--vybe-accent)] bg-white/10'
                    : 'text-white/70 hover:text-white hover:bg-white/10'
                }`}
              >
                <Shuffle className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    repeat:
                      settings.repeat === 'off'
                        ? 'all'
                        : settings.repeat === 'all'
                        ? 'one'
                        : 'off',
                  })
                }
                aria-label={`Video repeat mode: ${settings.repeat}`}
                className={`p-2 rounded-full transition-colors ${
                  settings.repeat !== 'off'
                    ? 'text-[var(--vybe-accent)] bg-white/10'
                    : 'text-white/70 hover:text-white hover:bg-white/10'
                }`}
              >
                {settings.repeat === 'one' ? (
                  <Repeat1 className="w-4 h-4" />
                ) : (
                  <Repeat className="w-4 h-4" />
                )}
              </button>

              {/* Volume Control */}
              <div className="flex items-center gap-1.5 ml-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={settings.muted ? 'Unmute video' : 'Mute video'}
                  className="p-2 rounded-full text-white/80 hover:text-white hover:bg-white/10"
                >
                  {settings.muted || settings.volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={volDisplay}
                  onChange={(e) => handleVolumeChange(Number.parseFloat(e.target.value))}
                  aria-label="Video volume"
                  className="vybe-slider hidden sm:block w-20 h-4"
                  style={{
                    backgroundImage: `linear-gradient(to right, var(--vybe-accent) 0%, var(--vybe-accent) ${volDisplay * 100}%, rgba(255,255,255,0.22) ${volDisplay * 100}%, rgba(255,255,255,0.22) 100%)`,
                    backgroundSize: '100% 4px',
                    backgroundRepeat: 'no-repeat',
                    backgroundPosition: 'center',
                  }}
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Playback Speed (0.25x - 2x) */}
              <select
                value={settings.playbackRate}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    playbackRate: Number.parseFloat(e.target.value),
                  })
                }
                aria-label="Playback speed"
                className="px-2.5 py-1.5 rounded-lg text-xs font-mono-num bg-white/10 text-white border border-white/15 focus:outline-none"
              >
                {VIDEO_SPEEDS.map((s) => (
                  <option key={s} value={s} className="bg-zinc-900 text-white">
                    {s}x
                  </option>
                ))}
              </select>

              {audioTracksInfo.length > 1 && (
                <select
                  aria-label="Audio track selection"
                  onChange={(e) => switchAudioTrack(Number.parseInt(e.target.value, 10))}
                  className="px-2.5 py-1.5 rounded-lg text-xs bg-white/10 text-white border border-white/15"
                >
                  {audioTracksInfo.map((t, i) => (
                    <option key={t.id} value={i} className="bg-zinc-900 text-white">
                      {t.label}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    subtitleStyle: {
                      ...settings.subtitleStyle,
                      enabled: !settings.subtitleStyle.enabled,
                    },
                  })
                }
                aria-label="Toggle subtitles"
                aria-pressed={settings.subtitleStyle.enabled}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium ${
                  settings.subtitleStyle.enabled
                    ? 'bg-white/25 text-white'
                    : 'bg-white/10 text-white/60'
                }`}
              >
                <Captions className="w-4 h-4" />
                <span className="hidden sm:inline">CC</span>
              </button>

              <button
                type="button"
                onClick={() => setSubMenuOpen((o) => !o)}
                aria-label="Subtitle options"
                aria-expanded={subMenuOpen}
                className={`p-2 rounded-lg transition-colors ${
                  subMenuOpen ? 'bg-white/25 text-white' : 'bg-white/10 hover:bg-white/20 text-white/90'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              <input
                ref={subInputRef}
                data-testid="subtitle-file-input"
                type="file"
                accept=".srt,.vtt"
                className="hidden"
                onChange={(e) => {
                  handleSubtitleFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />

              <button
                type="button"
                onClick={() => void handlePiP()}
                aria-label="Picture in Picture"
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white/90"
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => void handleFullscreen()}
                aria-label="Toggle fullscreen"
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white/90"
              >
                {isFullscreen ? (
                  <Minimize className="w-4 h-4" />
                ) : (
                  <Maximize className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right Video Playlist / Queue Drawer */}
      {queueOpen && (
        <aside className="lg:w-76 border-t lg:border-t-0 lg:border-l border-white/10 bg-zinc-950 p-4 overflow-y-auto shrink-0 max-h-48 lg:max-h-full">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-white/75 mb-3">
            <span className="inline-flex items-center gap-2">
              <ListVideo className="w-4 h-4" />
              <span>Up Next ({playlist.length})</span>
            </span>
            <button
              type="button"
              onClick={() => subInputRef.current?.click()}
              className="text-[11px] font-medium text-[var(--vybe-accent)] hover:underline"
            >
              + .SRT / .VTT
            </button>
          </div>
          <div className="space-y-2">
            {playlist.map((item, idx) => {
              const active = item.id === video.id;
              const res = formatResolution(item.width, item.height);
              return (
                <div
                  key={item.id}
                  className={`flex items-center gap-2 p-2 rounded-xl transition-colors ${
                    active ? 'bg-white/15 ring-1 ring-white/25' : 'hover:bg-white/10'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectVideo(item.id)}
                    className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                  >
                    <ArtworkImage
                      src={item.posterUrl}
                      alt={item.title}
                      isVideo
                      disableImage={!showThumbnails}
                      className="w-16 aspect-video rounded-lg shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{item.title}</p>
                      <p className="text-[11px] text-white/60 tabular-nums mt-0.5 truncate">
                        {item.format} · {formatTime(item.duration)}
                        {res ? ` · ${res}` : ''}
                      </p>
                      {item.lastPosition > 1.5 && item.lastPosition < item.duration - 1.5 && (
                        <p className="text-[10px] tabular-nums" style={{ color: 'var(--vybe-accent)' }}>
                          Resume {formatTime(item.lastPosition)}
                        </p>
                      )}
                    </div>
                  </button>
                  <div className="flex flex-col gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onReorderQueue(idx, idx - 1)}
                      aria-label={`Move ${item.title} up in queue`}
                      className="p-1 rounded text-white/55 hover:text-white disabled:opacity-20"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === playlist.length - 1}
                      onClick={() => onReorderQueue(idx, idx + 1)}
                      aria-label={`Move ${item.title} down in queue`}
                      className="p-1 rounded text-white/55 hover:text-white disabled:opacity-20"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      )}
    </div>
  );
}
