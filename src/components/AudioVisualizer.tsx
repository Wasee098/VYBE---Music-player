import { memo, useEffect, useRef } from 'react';
import type { VisualizerStyle } from '../types/media';

interface AudioVisualizerProps {
  analyserRef: React.MutableRefObject<AnalyserNode | null>;
  isPlaying: boolean;
  style: VisualizerStyle;
  fps?: number;
  dprCap?: number;
  bins?: number;
  simpleBars?: boolean;
  className?: string;
}

export const AudioVisualizer = memo(function AudioVisualizer({
  analyserRef,
  isPlaying,
  style,
  fps = 24,
  dprCap = 1.5,
  bins = 32,
  simpleBars = false,
  className = '',
}: AudioVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let lastDraw = 0;
    const frameInterval = Math.max(16, Math.round(1000 / Math.max(6, fps)));
    let phase = 0;

    // Cache accent color once per mount/effect instead of calling getComputedStyle every frame
    const accent =
      getComputedStyle(document.documentElement).getPropertyValue('--vybe-accent').trim() ||
      '#1DB954';

    // Pre-allocate reusable buffers to prevent GC pressure during playback
    const values = new Float32Array(bins);
    let rawBuffer: Uint8Array<ArrayBuffer> | null = null;

    const renderSingleFrame = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width === 0 || height === 0) return;

      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const analyser = analyserRef.current;
      if (analyser && isPlaying) {
        if (!rawBuffer || rawBuffer.length !== analyser.frequencyBinCount) {
          rawBuffer = new Uint8Array(analyser.frequencyBinCount);
        }
        analyser.getByteFrequencyData(rawBuffer);
        const usable = Math.min(rawBuffer.length, 48);
        for (let i = 0; i < bins; i += 1) {
          const idx = Math.floor((i / bins) * usable);
          values[i] = rawBuffer[idx] / 255;
        }
      } else {
        values.fill(0.05);
      }

      if (style === 'bars') {
        const barCount = Math.min(bins, Math.max(14, Math.floor(width / 12)));
        const gap = 4;
        const barWidth = Math.max(3, (width - gap * (barCount - 1)) / barCount);
        ctx.fillStyle = accent;
        for (let i = 0; i < barCount; i += 1) {
          const v = values[Math.floor((i / barCount) * bins)];
          const barH = Math.max(4, v * (height * 0.86));
          const x = i * (barWidth + gap);
          const y = (height - barH) / 2;
          ctx.globalAlpha = 0.35 + v * 0.65;
          if (simpleBars || typeof ctx.roundRect !== 'function') {
            ctx.fillRect(x, y, barWidth, barH);
          } else {
            ctx.beginPath();
            ctx.roundRect(x, y, barWidth, barH, barWidth / 2);
            ctx.fill();
          }
        }
        ctx.globalAlpha = 1;
      } else if (style === 'wave') {
        ctx.beginPath();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.25;
        ctx.lineCap = 'round';
        for (let i = 0; i < bins; i += 1) {
          const x = (i / (bins - 1)) * width;
          const amp = values[i] * (height * 0.42);
          const y = height / 2 + Math.sin(phase * 1.4 + i * 0.45) * amp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        if (!simpleBars) {
          ctx.beginPath();
          ctx.strokeStyle = accent;
          ctx.globalAlpha = 0.3;
          ctx.lineWidth = 1.75;
          for (let i = 0; i < bins; i += 1) {
            const x = (i / (bins - 1)) * width;
            const amp = values[i] * (height * 0.3);
            const y = height / 2 - Math.sin(phase * 1.1 + i * 0.42) * amp;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      } else {
        const cx = width / 2;
        const cy = height / 2;
        const baseRadius = Math.min(width, height) * 0.28;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.75;
        ctx.lineCap = 'round';
        for (let i = 0; i < bins; i += 1) {
          const angle = (i / bins) * Math.PI * 2 - Math.PI / 2;
          const len = 4 + values[i] * Math.min(width, height) * 0.16;
          const x1 = cx + Math.cos(angle) * baseRadius;
          const y1 = cy + Math.sin(angle) * baseRadius;
          const x2 = cx + Math.cos(angle) * (baseRadius + len);
          const y2 = cy + Math.sin(angle) * (baseRadius + len);
          ctx.globalAlpha = 0.38 + values[i] * 0.62;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    };

    // Draw one clean static frame when paused or reduced-motion (stops continuous rAF loop!)
    renderSingleFrame();
    if (!isPlaying || prefersReduced) {
      return;
    }

    const drawLoop = (timestamp: number) => {
      if (timestamp - lastDraw >= frameInterval) {
        lastDraw = timestamp;
        phase += 0.08;
        renderSingleFrame();
      }
      rafId = window.requestAnimationFrame(drawLoop);
    };

    rafId = window.requestAnimationFrame(drawLoop);
    return () => window.cancelAnimationFrame(rafId);
  }, [analyserRef, isPlaying, style, fps, dprCap, bins, simpleBars]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="audio-visualizer"
      aria-label="Audio frequency visualizer"
      className={`w-full h-full block ${className}`}
    />
  );
});
