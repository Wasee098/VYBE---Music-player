import { useCallback, useEffect, useRef, useState } from 'react';
import type { EqualizerSettings } from '../types/media';

interface UseAudioEngineOptions {
  equalizer: EqualizerSettings;
  volume: number;
  isMuted: boolean;
  timeUpdateMinIntervalMs?: number;
  onEnded: () => void;
  onTimeUpdate: (time: number) => void;
  onDurationChange: (duration: number) => void;
}

export function useAudioEngine({
  equalizer,
  volume,
  isMuted,
  timeUpdateMinIntervalMs = 250,
  onEnded,
  onTimeUpdate,
  onDurationChange,
}: UseAudioEngineOptions) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const [audioGraphReady, setAudioGraphReady] = useState(false);

  const onEndedRef = useRef(onEnded);
  const onTimeUpdateRef = useRef(onTimeUpdate);
  const onDurationChangeRef = useRef(onDurationChange);
  const minIntervalRef = useRef(timeUpdateMinIntervalMs);
  const lastEmitRef = useRef(0);
  const equalizerRef = useRef(equalizer);

  onEndedRef.current = onEnded;
  onTimeUpdateRef.current = onTimeUpdate;
  onDurationChangeRef.current = onDurationChange;
  minIntervalRef.current = timeUpdateMinIntervalMs;
  equalizerRef.current = equalizer;

  // Create persistent audio element once (prevents duplicate listeners & element churn)
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.crossOrigin = 'anonymous';
    audioRef.current = audio;

    const handleTime = () => {
      const now = performance.now();
      if (now - lastEmitRef.current < minIntervalRef.current) return;
      lastEmitRef.current = now;
      onTimeUpdateRef.current(audio.currentTime);
    };
    const handleDuration = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        onDurationChangeRef.current(audio.duration);
      }
    };
    const handleEnd = () => {
      lastEmitRef.current = 0;
      onEndedRef.current();
    };

    audio.addEventListener('timeupdate', handleTime);
    audio.addEventListener('loadedmetadata', handleDuration);
    audio.addEventListener('ended', handleEnd);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', handleTime);
      audio.removeEventListener('loadedmetadata', handleDuration);
      audio.removeEventListener('ended', handleEnd);
      audio.removeAttribute('src');
      audio.load();
      audioRef.current = null;
      if (ctxRef.current) {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
      sourceRef.current = null;
      filtersRef.current = [];
      analyserRef.current = null;
    };
  }, []);

  // Apply volume & mute
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = Math.max(0, Math.min(1, isMuted ? 0 : volume));
  }, [volume, isMuted]);

  const ensureAudioGraph = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (ctxRef.current) {
      if (ctxRef.current.state === 'suspended') {
        ctxRef.current.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const eq = equalizerRef.current;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.8;

      const filters = eq.bands.map((band, index) => {
        const filter = ctx.createBiquadFilter();
        if (index === 0) filter.type = 'lowshelf';
        else if (index === eq.bands.length - 1) filter.type = 'highshelf';
        else filter.type = 'peaking';
        filter.frequency.value = band.frequency;
        filter.Q.value = 1.1;
        filter.gain.value = eq.enabled ? band.gain : 0;
        return filter;
      });

      let node: AudioNode = source;
      for (const filter of filters) {
        node.connect(filter);
        node = filter;
      }
      node.connect(analyser);
      analyser.connect(ctx.destination);

      ctxRef.current = ctx;
      sourceRef.current = source;
      filtersRef.current = filters;
      analyserRef.current = analyser;
      setAudioGraphReady(true);
    } catch {
      // Fallback: audio still plays directly via native HTMLAudioElement without EQ graph
    }
  }, []);

  // Only spin up Web Audio graph lazily when user enables EQ
  useEffect(() => {
    if (equalizer.enabled && audioRef.current?.src && !ctxRef.current) {
      ensureAudioGraph();
    }
    const filters = filtersRef.current;
    if (!filters.length) return;
    equalizer.bands.forEach((band, idx) => {
      const f = filters[idx];
      if (!f) return;
      f.gain.value = equalizer.enabled ? band.gain : 0;
    });
  }, [equalizer, ensureAudioGraph]);

  const loadAndPlay = useCallback(
    async (srcUrl: string, autoplay = true) => {
      const audio = audioRef.current;
      if (!audio) return false;
      if (audio.src !== srcUrl) {
        audio.src = srcUrl;
        audio.load();
      }
      lastEmitRef.current = 0;
      if (autoplay) {
        // Bypass Web Audio DSP when EQ is off & graph hasn't been requested (saves battery/CPU)
        if (equalizerRef.current.enabled) {
          ensureAudioGraph();
        } else if (ctxRef.current?.state === 'suspended') {
          ctxRef.current.resume().catch(() => {});
        }
        try {
          await audio.play();
          return true;
        } catch {
          return false;
        }
      }
      return true;
    },
    [ensureAudioGraph]
  );

  const play = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !audio.src) return false;
    if (equalizerRef.current.enabled) {
      ensureAudioGraph();
    } else if (ctxRef.current?.state === 'suspended') {
      ctxRef.current.resume().catch(() => {});
    }
    try {
      await audio.play();
      return true;
    } catch {
      return false;
    }
  }, [ensureAudioGraph]);

  const pause = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const seek = useCallback((time: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(time)) return;
    audio.currentTime = Math.max(0, time);
    lastEmitRef.current = performance.now();
    onTimeUpdateRef.current(audio.currentTime);
  }, []);

  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    lastEmitRef.current = 0;
    onTimeUpdateRef.current(0);
  }, []);

  const unload = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    lastEmitRef.current = 0;
    onTimeUpdateRef.current(0);
  }, []);

  return {
    audioRef,
    analyserRef,
    audioGraphReady,
    ensureAudioGraph,
    loadAndPlay,
    play,
    pause,
    seek,
    stop,
    unload,
  };
}
