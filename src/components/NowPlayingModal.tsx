import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  AudioWaveform,
  ChevronDown,
  FileText,
  Heart,
  ListMusic,
  MoreVertical,
  Pause,
  Pencil,
  Play,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Speaker,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AudioTrack,
  EqualizerSettings,
  PlayerLayoutStyle,
  RepeatMode,
  VisualizerStyle,
} from '../types/media';
import { findActiveLyricIndex, formatTime, parseLyrics } from '../utils/audioMath';
import { formatPlayCount } from '../utils/playCount';
import { type ArtworkPalette, DEFAULT_BURGUNDY_PALETTE } from '../utils/artworkPalette';
import { extractArtworkPalette } from '../platform/colorExtractor';
import { DEFAULT_EQUALIZER_PRESETS } from '../utils/backup';
import { type PlaybackTimeStore, usePlaybackTime } from '../hooks/usePlaybackTime';
import { ArtworkImage } from './ArtworkImage';
import { AudioVisualizer } from './AudioVisualizer';

type OverlayDrawer = 'none' | 'queue' | 'eq' | 'visualizer' | 'devices';

interface AudioOutputOption {
  deviceId: string;
  label: string;
}

interface NowPlayingModalProps {
  track: AudioTrack;
  contextLabel?: string;
  contextName?: string;
  queueTracks: AudioTrack[];
  currentQueueIndex: number;
  isPlaying: boolean;
  timeStore: PlaybackTimeStore;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  layoutStyle: PlayerLayoutStyle;
  visualizerStyle: VisualizerStyle;
  enableVisualizer: boolean;
  enableVinylSpin: boolean;
  visualizerFps: number;
  visualizerDpr: number;
  visualizerBins: number;
  simpleBars: boolean;
  useSimpleBackground: boolean;
  lowEndActive?: boolean;
  equalizer: EqualizerSettings;
  sleepRemainingSec: number | null;
  analyserRef: React.MutableRefObject<AnalyserNode | null>;
  audioRef?: React.MutableRefObject<HTMLAudioElement | null>;
  onEnsureAudioGraph: () => void;
  onClose: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeek: (time: number) => void;
  onNotify?: (msg: string) => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleFavorite: (trackId: string) => void;
  onPlayQueueIndex: (idx: number) => void;
  onMoveQueueItem: (from: number, to: number) => void;
  onRemoveQueueItem: (idx: number) => void;
  onClearQueue: () => void;
  onEqualizerChange: (eq: EqualizerSettings) => void;
  onVisualizerStyleChange: (style: VisualizerStyle) => void;
  onSetSleepTimer: (minutes: number | null) => void;
  onUpdateLyrics: (trackId: string, lyrics: string) => void;
  onEditMetadata: (track: AudioTrack) => void;
}

export const NowPlayingModal = memo(function NowPlayingModal({
  track,
  contextLabel = 'PLAYING FROM LOCAL LIBRARY',
  contextName,
  queueTracks,
  currentQueueIndex,
  isPlaying,
  timeStore,
  volume,
  isMuted,
  shuffle,
  repeat,
  layoutStyle,
  visualizerStyle,
  enableVisualizer,
  enableVinylSpin,
  visualizerFps,
  visualizerDpr,
  visualizerBins,
  simpleBars,
  useSimpleBackground,
  lowEndActive = false,
  equalizer,
  sleepRemainingSec,
  analyserRef,
  audioRef,
  onEnsureAudioGraph,
  onClose,
  onTogglePlay,
  onNext,
  onPrevious,
  onSeek,
  onNotify,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavorite,
  onPlayQueueIndex,
  onMoveQueueItem,
  onRemoveQueueItem,
  onClearQueue,
  onEqualizerChange,
  onVisualizerStyleChange,
  onSetSleepTimer,
  onUpdateLyrics,
  onEditMetadata,
}: NowPlayingModalProps) {
  const { currentTime, duration } = usePlaybackTime(timeStore);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const [drawer, setDrawer] = useState<OverlayDrawer>('none');
  const [forceVisualizer, setForceVisualizer] = useState(false);
  const [outputDevices, setOutputDevices] = useState<AudioOutputOption[]>([]);
  const [selectedSinkId, setSelectedSinkId] = useState<string>('default');
  const [sinkSupported, setSinkSupported] = useState(false);

  // Dynamic artwork vertical palette with lightweight opacity cross-fade
  const [activePalette, setActivePalette] = useState<ArtworkPalette>(DEFAULT_BURGUNDY_PALETTE);
  const [prevGradient, setPrevGradient] = useState<string>(DEFAULT_BURGUNDY_PALETTE.gradientCss);
  const [fadeIn, setFadeIn] = useState(true);

  const lyricsInputRef = useRef<HTMLInputElement | null>(null);
  const lyricsSectionRef = useRef<HTMLElement | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const sleepContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const fadeTimerRef = useRef<number | null>(null);

  const disableTransitions = lowEndActive || useSimpleBackground;

  useEffect(() => {
    let mounted = true;
    extractArtworkPalette(track.artworkUrl).then((nextPalette) => {
      if (!mounted) return;
      setActivePalette((prev) => {
        if (prev.gradientCss === nextPalette.gradientCss) return prev;
        if (!disableTransitions) {
          setPrevGradient(prev.gradientCss);
          setFadeIn(false);
          if (fadeTimerRef.current) window.clearTimeout(fadeTimerRef.current);
          fadeTimerRef.current = window.setTimeout(() => {
            setFadeIn(true);
          }, 24);
        } else {
          setPrevGradient(nextPalette.gradientCss);
          setFadeIn(true);
        }
        return nextPalette;
      });
    });
    return () => {
      mounted = false;
      if (fadeTimerRef.current) window.clearTimeout(fadeTimerRef.current);
    };
  }, [track.artworkUrl, disableTransitions]);

  // Close menus on outside click
  useEffect(() => {
    if (!menuOpen && !sleepMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuOpen && menuContainerRef.current && !menuContainerRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (sleepMenuOpen && sleepContainerRef.current && !sleepContainerRef.current.contains(target)) {
        setSleepMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen, sleepMenuOpen]);

  // Keyboard Escape closes drawers/menus first, then minimizes player
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (drawer !== 'none') {
        setDrawer('none');
      } else if (menuOpen || sleepMenuOpen) {
        setMenuOpen(false);
        setSleepMenuOpen(false);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer, menuOpen, sleepMenuOpen, onClose]);

  const lyricLines = useMemo(() => parseLyrics(track.lyrics ?? ''), [track.lyrics]);
  const hasSyncedTimestamps = useMemo(
    () => lyricLines.some((line) => line.time >= 0),
    [lyricLines]
  );
  const activeLyricIdx = useMemo(
    () => findActiveLyricIndex(lyricLines, currentTime),
    [lyricLines, currentTime]
  );
  const previewLyricLine = useMemo(() => {
    if (lyricLines.length === 0) return '';
    if (activeLyricIdx >= 0 && lyricLines[activeLyricIdx]?.text) {
      return lyricLines[activeLyricIdx].text;
    }
    return lyricLines.find((l) => l.text.trim().length > 0)?.text ?? '';
  }, [lyricLines, activeLyricIdx]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const resolvedContextName = contextName || track.album || track.folder || 'Imported Music';

  const handleLyricsFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateLyrics(track.id, reader.result);
        onNotify?.(`Loaded lyrics from ${file.name}.`);
      }
    };
    reader.readAsText(file);
  };

  const handleShare = async () => {
    const shareText = `${track.title} — ${track.artist}${track.album ? ` (${track.album})` : ''}`;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: track.title, text: shareText });
        return;
      }
    } catch {
      // User canceled share sheet; fall through only if clipboard is preferred
      return;
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(shareText);
        onNotify?.('Track info copied to clipboard.');
        return;
      }
    } catch {
      // ignore
    }
    onNotify?.(`Now playing: ${shareText}`);
  };

  const openAudioDevices = async () => {
    setDrawer('devices');
    const audioEl = audioRef?.current as (HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
      sinkId?: string;
    }) | null;
    const canSetSink = Boolean(audioEl && typeof audioEl.setSinkId === 'function');
    setSinkSupported(canSetSink);
    if (audioEl?.sinkId) setSelectedSinkId(audioEl.sinkId);

    try {
      if (navigator.mediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function') {
        const list = await navigator.mediaDevices.enumerateDevices();
        const outputs = list
          .filter((d) => d.kind === 'audiooutput')
          .map((d, idx) => ({
            deviceId: d.deviceId || `output-${idx}`,
            label: d.label || (d.deviceId === 'default' ? 'Default audio output' : `Audio output ${idx + 1}`),
          }));
        if (outputs.length > 0) {
          setOutputDevices(outputs);
          return;
        }
      }
    } catch {
      // ignore permission/browser restriction
    }
    setOutputDevices([{ deviceId: 'default', label: 'Default device audio output' }]);
  };

  const handleSelectSink = async (deviceId: string) => {
    const audioEl = audioRef?.current as (HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    }) | null;
    if (!audioEl || typeof audioEl.setSinkId !== 'function') {
      onNotify?.('Audio routing is managed by your device system settings.');
      return;
    }
    try {
      await audioEl.setSinkId(deviceId);
      setSelectedSinkId(deviceId);
      onNotify?.('Audio output updated.');
    } catch {
      onNotify?.('Could not switch audio output in this browser.');
    }
  };

  const applyEqPreset = (presetName: string) => {
    const gains = DEFAULT_EQUALIZER_PRESETS[presetName];
    if (!gains) return;
    onEqualizerChange({
      enabled: true,
      presetName,
      bands: equalizer.bands.map((b, i) => ({ ...b, gain: gains[i] ?? 0 })),
    });
  };

  const setBandGain = (index: number, gain: number) => {
    onEqualizerChange({
      enabled: true,
      presetName: 'Custom',
      bands: equalizer.bands.map((b, i) => (i === index ? { ...b, gain } : b)),
    });
  };

  const scrollToLyrics = () => {
    lyricsSectionRef.current?.scrollIntoView({ behavior: disableTransitions ? 'auto' : 'smooth' });
  };

  const repeatLabel = repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat all' : 'Repeat off';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Full screen now playing"
      data-testid="now-playing-modal"
      className="fixed inset-0 z-50 flex flex-col overflow-hidden text-white"
      style={{ backgroundColor: activePalette.bottomColor }}
    >
      {/* Hidden shared lyrics file picker */}
      <input
        ref={lyricsInputRef}
        type="file"
        accept=".lrc,.txt,text/plain"
        className="hidden"
        onChange={(e) => {
          handleLyricsFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Base vertical gradient layer (previous palette during cross-fade) */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{ backgroundImage: prevGradient }}
      />
      {/* Active artwork-derived vertical gradient layer */}
      <div
        aria-hidden="true"
        data-testid="now-playing-gradient"
        data-palette-top={activePalette.topColor}
        data-palette-bottom={activePalette.bottomColor}
        data-is-fallback={activePalette.isFallback ? 'true' : 'false'}
        className={`absolute inset-0 pointer-events-none ${
          disableTransitions ? '' : 'transition-opacity duration-500 ease-out'
        }`}
        style={{
          backgroundImage: activePalette.gradientCss,
          opacity: fadeIn ? 1 : 0,
        }}
      />
      {/* Lightweight contrast scrim for bright/mixed artwork readability (zero blur/backdrop-filter) */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none bg-black"
        style={{ opacity: activePalette.overlayOpacity }}
      />

      {/* Scrollable full-screen stage */}
      <div
        ref={scrollContainerRef}
        className="relative z-10 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-safe"
      >
        <div className="w-full max-w-[460px] mx-auto px-5 sm:px-6 pt-safe pb-safe-lg flex flex-col min-h-full">
          {/* Primary player viewport */}
          <div className="flex flex-col justify-between min-h-[calc(96dvh-var(--vybe-safe-top)-var(--vybe-safe-bottom))] pt-1 pb-2 gap-2.5">
            {/* Top Header */}
            <header className="flex items-center justify-between gap-2 pt-1 shrink-0">
              <button
                type="button"
                onClick={onClose}
                aria-label="Minimize player"
                className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-full text-white/95 hover:bg-white/10 active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ChevronDown className="w-7 h-7 stroke-[2]" />
              </button>

              <div className="text-center min-w-0 flex-1 px-1">
                <p className="text-[10px] font-semibold tracking-[0.14em] uppercase text-white/70 truncate">
                  {contextLabel}
                </p>
                <p className="text-[13px] font-bold text-white truncate leading-snug mt-0.5">
                  {resolvedContextName}
                </p>
              </div>

              <div className="relative -mr-2" ref={menuContainerRef}>
                <button
                  type="button"
                  data-testid="now-playing-menu-btn"
                  onClick={() => {
                    setMenuOpen((v) => !v);
                    setSleepMenuOpen(false);
                  }}
                  aria-label="More options"
                  aria-expanded={menuOpen}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-white/95 hover:bg-white/10 active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <MoreVertical className="w-5 h-5" />
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-12 z-40 w-60 rounded-2xl border border-white/12 py-2 text-sm text-white shadow-xl"
                    style={{ backgroundColor: '#1E1517' }}
                  >
                    <div className="px-4 py-2 border-b border-white/10">
                      <p className="text-xs font-semibold truncate">{track.title}</p>
                      <p className="text-[11px] text-white/60 font-mono-num mt-0.5">
                        {formatPlayCount(track.playCount ?? 0)} · {track.format}
                      </p>
                    </div>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onCycleRepeat();
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-white/10"
                    >
                      <span className="flex items-center gap-3">
                        {repeat === 'one' ? (
                          <Repeat1 className="w-4 h-4 text-white/75" />
                        ) : (
                          <Repeat className="w-4 h-4 text-white/75" />
                        )}
                        <span>{repeatLabel}</span>
                      </span>
                      {repeat !== 'off' && (
                        <span className="w-1.5 h-1.5 rounded-full bg-white" />
                      )}
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setDrawer('eq');
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-white/10"
                    >
                      <SlidersHorizontal className="w-4 h-4 text-white/75" />
                      <span>Equalizer ({equalizer.enabled ? equalizer.presetName : 'Off'})</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        if (enableVisualizer || forceVisualizer) onEnsureAudioGraph();
                        setDrawer('visualizer');
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-white/10"
                    >
                      <AudioWaveform className="w-4 h-4 text-white/75" />
                      <span>Audio Visualizer</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        lyricsInputRef.current?.click();
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-white/10"
                    >
                      <FileText className="w-4 h-4 text-white/75" />
                      <span>Load .lrc / .txt lyrics</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onEditMetadata(track);
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-white/10"
                    >
                      <Pencil className="w-4 h-4 text-white/75" />
                      <span>Edit details &amp; lyrics</span>
                    </button>

                    {/* Compact volume control inside menu to keep primary transport stage minimal */}
                    <div className="px-4 pt-2.5 pb-1.5 mt-1 border-t border-white/10 flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={onToggleMute}
                        aria-label={isMuted ? 'Unmute' : 'Mute'}
                        className="p-1 text-white/75 hover:text-white"
                      >
                        {isMuted || volume === 0 ? (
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
                        value={isMuted ? 0 : volume}
                        onChange={(e) => onVolumeChange(Number.parseFloat(e.target.value))}
                        aria-label="Volume control"
                        className="vybe-slider vybe-slider-white flex-1 h-4"
                        style={{
                          backgroundImage: `linear-gradient(to right, #FFFFFF 0%, #FFFFFF ${(isMuted ? 0 : volume) * 100}%, rgba(255,255,255,0.22) ${(isMuted ? 0 : volume) * 100}%, rgba(255,255,255,0.22) 100%)`,
                          backgroundSize: '100% 3px',
                          backgroundRepeat: 'no-repeat',
                          backgroundPosition: 'center',
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </header>

            {/* Centered Large Square Rounded Album Artwork */}
            <div className="flex-1 flex flex-col items-center justify-center py-1">
              <div
                className={`w-full ${
                  layoutStyle === 'compact'
                    ? 'max-w-[min(260px,calc(36dvh-(var(--vybe-safe-top)+var(--vybe-safe-bottom))*0.45))]'
                    : 'max-w-[min(356px,calc(42dvh-(var(--vybe-safe-top)+var(--vybe-safe-bottom))*0.6))] sm:max-w-[min(384px,calc(44dvh-(var(--vybe-safe-top)+var(--vybe-safe-bottom))*0.6))]'
                }`}
              >
                <div
                  className={`relative aspect-square w-full overflow-hidden ${
                    layoutStyle === 'vinyl' ? 'rounded-full' : 'rounded-xl'
                  } ${lowEndActive ? '' : 'shadow-[0_18px_40px_rgba(0,0,0,0.45)]'}`}
                  style={
                    layoutStyle === 'vinyl' && isPlaying && enableVinylSpin
                      ? { animation: 'vybe-spin 18s linear infinite' }
                      : undefined
                  }
                >
                  <ArtworkImage
                    src={track.artworkUrl}
                    alt={track.album || track.title}
                    fallbackTitle={track.title}
                    className="w-full h-full"
                    eager
                  />
                  {layoutStyle === 'vinyl' && (
                    <div
                      className="absolute inset-0 flex items-center justify-center pointer-events-none"
                      aria-hidden="true"
                    >
                      <div className="w-16 h-16 rounded-full bg-black/75 border-4 border-white/15" />
                    </div>
                  )}
                </div>

                {/* Highlighted Inline Lyric Preview (gracefully omitted if no lyrics) */}
                {previewLyricLine && (
                  <button
                    type="button"
                    onClick={scrollToLyrics}
                    className="mt-4 w-full text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  >
                    <p className="text-[15px] font-semibold text-white/95 leading-snug line-clamp-2">
                      {previewLyricLine}
                    </p>
                  </button>
                )}
              </div>
            </div>

            {/* Bottom Player Controls Stack */}
            <div className="space-y-4 shrink-0">
              {/* Track Title / Artist + Heart */}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-[22px] sm:text-2xl font-extrabold tracking-tight text-white truncate leading-tight">
                    {track.title}
                  </h2>
                  <p className="text-[15px] text-white/70 truncate mt-0.5 font-medium">
                    {track.artist}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleFavorite(track.id)}
                  aria-label={track.favorite ? 'Remove from favorites' : 'Add to favorites'}
                  className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <Heart
                    className={`w-6 h-6 ${track.favorite ? '' : 'text-white/90'}`}
                    style={
                      track.favorite
                        ? { color: 'var(--vybe-accent)', fill: 'var(--vybe-accent)' }
                        : undefined
                    }
                  />
                </button>
              </div>

              {/* Minimal White Progress Bar */}
              <div className="space-y-1">
                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={0.1}
                  value={Math.min(currentTime, duration || 1)}
                  onChange={(e) => onSeek(Number.parseFloat(e.target.value))}
                  aria-label="Seek playback position"
                  className="vybe-slider vybe-slider-white w-full h-5"
                  style={{
                    backgroundImage: `linear-gradient(to right, #FFFFFF 0%, #FFFFFF ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%, rgba(255,255,255,0.22) 100%)`,
                    backgroundSize: '100% 4px',
                    backgroundRepeat: 'no-repeat',
                    backgroundPosition: 'center',
                  }}
                />
                <div className="flex items-center justify-between text-[11px] font-mono-num text-white/65">
                  <span>{formatTime(currentTime)}</span>
                  <span>{formatTime(duration)}</span>
                </div>
              </div>

              {/* Exact 5-Button Primary Transport Row: Shuffle / Prev / Play-Pause / Next / Sleep Timer */}
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={onToggleShuffle}
                  aria-label="Toggle shuffle"
                  aria-pressed={shuffle}
                  className={`relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                    shuffle ? 'text-white' : 'text-white/75'
                  }`}
                  style={shuffle ? { color: 'var(--vybe-accent)' } : undefined}
                >
                  <Shuffle className="w-[22px] h-[22px]" />
                  {shuffle && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1 w-1 h-1 rounded-full"
                      style={{ backgroundColor: 'var(--vybe-accent)' }}
                    />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onPrevious}
                  aria-label="Previous track"
                  className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-full text-white hover:bg-white/10 active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <SkipBack className="w-8 h-8 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  data-testid="now-playing-play-btn"
                  className="w-16 h-16 rounded-full bg-white text-[#121212] flex items-center justify-center active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                >
                  {isPlaying ? (
                    <Pause className="w-7 h-7 fill-current" />
                  ) : (
                    <Play className="w-7 h-7 fill-current ml-1" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Next track"
                  className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-full text-white hover:bg-white/10 active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <SkipForward className="w-8 h-8 fill-current" />
                </button>

                <div className="relative" ref={sleepContainerRef}>
                  <button
                    type="button"
                    onClick={() => {
                      setSleepMenuOpen((v) => !v);
                      setMenuOpen(false);
                    }}
                    aria-label="Sleep timer"
                    aria-expanded={sleepMenuOpen}
                    className={`relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                      sleepRemainingSec !== null ? '' : 'text-white/75'
                    }`}
                    style={sleepRemainingSec !== null ? { color: 'var(--vybe-accent)' } : undefined}
                  >
                    <Timer className="w-[22px] h-[22px]" />
                    {sleepRemainingSec !== null && (
                      <span
                        className="absolute -bottom-0.5 text-[9px] font-mono-num font-bold leading-none whitespace-nowrap"
                        style={{ color: 'var(--vybe-accent)' }}
                      >
                        {formatTime(sleepRemainingSec)}
                      </span>
                    )}
                  </button>

                  {sleepMenuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 bottom-12 z-40 w-44 rounded-2xl border border-white/12 py-1.5 text-sm text-white shadow-xl"
                      style={{ backgroundColor: '#1E1517' }}
                    >
                      <p className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/50">
                        Sleep timer
                      </p>
                      {[5, 15, 30, 60].map((m) => (
                        <button
                          key={m}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onSetSleepTimer(m);
                            setSleepMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left hover:bg-white/10"
                        >
                          {m} minutes
                        </button>
                      ))}
                      {sleepRemainingSec !== null && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onSetSleepTimer(null);
                            setSleepMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-red-400 hover:bg-white/10 border-t border-white/10 mt-1"
                        >
                          Turn off timer
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Actions Row: Audio Output (left), Share & Queue (right) */}
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => void openAudioDevices()}
                  aria-label="Audio output device"
                  className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-full text-white/80 hover:text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <Speaker className="w-[19px] h-[19px]" />
                </button>

                <div className="flex items-center gap-1 -mr-2">
                  <button
                    type="button"
                    onClick={() => void handleShare()}
                    aria-label="Share track details"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-white/80 hover:text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <Share2 className="w-[19px] h-[19px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawer('queue')}
                    aria-label="Open playback queue"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-white/80 hover:text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <ListMusic className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Scrollable Burgundy Lyrics Panel matching Artwork Hue */}
          <section
            ref={lyricsSectionRef}
            data-testid="now-playing-lyrics-panel"
            data-lyrics-bg={activePalette.lyricsPanelBg}
            data-lyrics-header-bg={activePalette.lyricsHeaderBg}
            aria-label="Lyrics panel"
            className="mt-3 rounded-2xl overflow-hidden"
            style={{ backgroundColor: activePalette.lyricsPanelBg }}
          >
            <div
              className="flex items-center justify-between gap-3 px-5 py-3.5"
              style={{ backgroundColor: activePalette.lyricsHeaderBg }}
            >
              <div>
                <h3 className="text-base font-extrabold text-white tracking-tight">Lyrics</h3>
                <p className="text-[11px] font-medium text-white/75">
                  {lyricLines.length > 0
                    ? hasSyncedTimestamps
                      ? 'Synced · tap a line to seek'
                      : 'Local lyrics'
                    : 'Offline text & LRC support'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => lyricsInputRef.current?.click()}
                className="px-3 py-1.5 rounded-full bg-black/25 hover:bg-black/35 text-xs font-semibold text-white whitespace-nowrap"
              >
                Load .lrc / .txt
              </button>
            </div>

            <div className="px-5 py-6 space-y-3.5 max-h-[380px] overflow-y-auto">
              {lyricLines.length === 0 ? (
                <div className="py-6 text-center space-y-2 text-white/80">
                  <FileText className="w-7 h-7 mx-auto opacity-60" />
                  <p className="text-sm font-semibold text-white">No local lyrics yet</p>
                  <p className="text-xs text-white/65 max-w-xs mx-auto">
                    Load a local .LRC or .TXT file to read along or jump directly to lyrics.
                  </p>
                </div>
              ) : (
                lyricLines.map((line, idx) => {
                  const active = idx === activeLyricIdx;
                  const canSeek = line.time >= 0;
                  return (
                    <button
                      key={`${idx}-${line.time}`}
                      type="button"
                      disabled={!canSeek}
                      onClick={() => {
                        if (canSeek) onSeek(line.time);
                      }}
                      className={`block w-full text-left leading-snug ${
                        active
                          ? 'text-xl font-extrabold text-white'
                          : 'text-base font-bold text-white/55 hover:text-white/80'
                      } ${canSeek ? 'cursor-pointer' : 'cursor-default'}`}
                    >
                      {line.text}
                    </button>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Lightweight Opaque Slide-Up Drawer for Queue / EQ / Visualizer / Audio Output */}
      {drawer !== 'none' && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
          onClick={() => setDrawer('none')}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={
              drawer === 'queue'
                ? 'Playback queue'
                : drawer === 'eq'
                  ? 'Equalizer'
                  : drawer === 'visualizer'
                    ? 'Audio visualizer'
                    : 'Audio output devices'
            }
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[82vh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-white/12 text-white overflow-hidden"
            style={{ backgroundColor: '#171113' }}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0">
              <h3 className="text-base font-bold">
                {drawer === 'queue' && `Up Next (${queueTracks.length})`}
                {drawer === 'eq' && '5-Band Equalizer'}
                {drawer === 'visualizer' && 'Audio Visualizer'}
                {drawer === 'devices' && 'Audio Output'}
              </h3>
              <div className="flex items-center gap-2">
                {drawer === 'queue' && queueTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearQueue}
                    className="text-xs font-medium text-white/65 hover:text-red-400 px-2 py-1"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDrawer('none')}
                  aria-label="Close panel"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full hover:bg-white/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {drawer === 'queue' && (
                <div className="space-y-1">
                  {queueTracks.length === 0 ? (
                    <p className="py-10 text-center text-sm text-white/65">Queue is empty.</p>
                  ) : (
                    queueTracks.map((qt, idx) => {
                      const active = idx === currentQueueIndex;
                      return (
                        <div
                          key={`${qt.id}-${idx}`}
                          className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl ${
                            active ? 'bg-white/12' : 'hover:bg-white/5'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onPlayQueueIndex(idx)}
                            className="flex items-center gap-3 flex-1 min-w-0 text-left"
                          >
                            <ArtworkImage
                              src={qt.artworkUrl}
                              alt={qt.album}
                              fallbackTitle={qt.title}
                              className="w-10 h-10 rounded-lg shrink-0"
                            />
                            <div className="min-w-0">
                              <p
                                className="text-sm font-semibold truncate"
                                style={active ? { color: 'var(--vybe-accent)' } : undefined}
                              >
                                {qt.title}
                              </p>
                              <p className="text-xs text-white/60 truncate">{qt.artist}</p>
                            </div>
                          </button>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => onMoveQueueItem(idx, idx - 1)}
                              aria-label={`Move ${qt.title} up`}
                              className="p-2 rounded text-white/60 hover:text-white disabled:opacity-25"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === queueTracks.length - 1}
                              onClick={() => onMoveQueueItem(idx, idx + 1)}
                              aria-label={`Move ${qt.title} down`}
                              className="p-2 rounded text-white/60 hover:text-white disabled:opacity-25"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveQueueItem(idx)}
                              aria-label={`Remove ${qt.title} from queue`}
                              className="p-2 rounded text-white/60 hover:text-red-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {drawer === 'eq' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-white/65">
                      Real-time Web Audio biquad filtering · {equalizer.presetName}
                    </p>
                    <button
                      type="button"
                      onClick={() => onEqualizerChange({ ...equalizer, enabled: !equalizer.enabled })}
                      aria-pressed={equalizer.enabled}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
                        equalizer.enabled ? '' : 'bg-white/10 text-white/75'
                      }`}
                      style={
                        equalizer.enabled
                          ? { backgroundColor: 'var(--vybe-accent)', color: 'var(--vybe-accent-fg)' }
                          : undefined
                      }
                    >
                      {equalizer.enabled ? 'Enabled' : 'Bypassed'}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {Object.keys(DEFAULT_EQUALIZER_PRESETS).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => applyEqPreset(preset)}
                        className={`px-3 py-1 rounded-lg text-xs font-medium ${
                          equalizer.enabled && equalizer.presetName === preset
                            ? 'bg-white text-black font-semibold'
                            : 'bg-white/10 text-white/75 hover:text-white'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-5 gap-2 pt-1">
                    {equalizer.bands.map((band, idx) => (
                      <div key={band.frequency} className="flex flex-col items-center gap-2">
                        <span className="text-[11px] font-mono-num text-white/70">
                          {band.gain > 0 ? `+${band.gain}` : band.gain}dB
                        </span>
                        <input
                          type="range"
                          min={-12}
                          max={12}
                          step={1}
                          value={band.gain}
                          onChange={(e) => setBandGain(idx, Number.parseInt(e.target.value, 10))}
                          aria-label={`${band.label} gain`}
                          className="vybe-slider vybe-slider-white w-20 h-6 -rotate-90 my-8"
                          style={{
                            backgroundImage: `linear-gradient(to right, #FFFFFF 0%, #FFFFFF ${((band.gain + 12) / 24) * 100}%, rgba(255,255,255,0.22) ${((band.gain + 12) / 24) * 100}%, rgba(255,255,255,0.22) 100%)`,
                            backgroundSize: '100% 4px',
                            backgroundRepeat: 'no-repeat',
                            backgroundPosition: 'center',
                          }}
                        />
                        <span className="text-[11px] font-mono-num text-white/55">
                          {band.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {drawer === 'visualizer' && (
                <div className="space-y-4">
                  <div className="h-56 w-full rounded-2xl bg-black/45 border border-white/10 p-4 flex items-center justify-center">
                    {enableVisualizer || forceVisualizer ? (
                      <AudioVisualizer
                        analyserRef={analyserRef}
                        isPlaying={isPlaying}
                        style={visualizerStyle}
                        fps={visualizerFps}
                        dprCap={visualizerDpr}
                        bins={visualizerBins}
                        simpleBars={simpleBars}
                      />
                    ) : (
                      <div className="text-center space-y-2.5 max-w-xs">
                        <AudioWaveform className="w-7 h-7 mx-auto text-white/50" />
                        <p className="text-sm font-medium">
                          Visualizer paused in Low-End Device Mode
                        </p>
                        <p className="text-xs text-white/65">
                          Saves CPU, GPU, and battery while audio keeps playing smoothly.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setForceVisualizer(true);
                            onEnsureAudioGraph();
                          }}
                          className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white/12 hover:bg-white/20"
                        >
                          Enable visualizer
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-center gap-2">
                    {(['bars', 'wave', 'ring'] as VisualizerStyle[]).map((style) => (
                      <button
                        key={style}
                        type="button"
                        onClick={() => onVisualizerStyleChange(style)}
                        className={`px-4 py-1.5 rounded-lg text-xs font-medium capitalize ${
                          visualizerStyle === style
                            ? 'bg-white text-black font-semibold'
                            : 'bg-white/10 text-white/75 hover:text-white'
                        }`}
                      >
                        {style}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {drawer === 'devices' && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    {outputDevices.map((dev) => {
                      const active = dev.deviceId === selectedSinkId;
                      return (
                        <button
                          key={dev.deviceId}
                          type="button"
                          onClick={() => void handleSelectSink(dev.deviceId)}
                          className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-left ${
                            active ? 'bg-white/14' : 'bg-white/5 hover:bg-white/10'
                          }`}
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <Speaker className="w-4 h-4 shrink-0 text-white/80" />
                            <span className="text-sm font-medium truncate">{dev.label}</span>
                          </span>
                          {active && (
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: 'var(--vybe-accent)' }}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-xs text-white/55 px-1 leading-relaxed">
                    {sinkSupported
                      ? 'Choose an available output device for local playback.'
                      : 'Bluetooth, wired headphones, and speaker routing follow your device system audio settings. VYBE never casts or uploads audio online.'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
