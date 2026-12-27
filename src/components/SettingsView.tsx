import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Gauge,
  ImagePlus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Timer,
  Upload,
} from 'lucide-react';
import type {
  BackgroundStyle,
  EqualizerSettings,
  PerformanceProfile,
  PlayerLayoutStyle,
  PlayerSettings,
  ThemeMode,
  ThemeSettings,
  TitleDisplayMode,
  VisualizerStyle,
} from '../types/media';
import { formatTime } from '../utils/audioMath';
import { DEFAULT_EQUALIZER_PRESETS } from '../utils/backup';
import { PERFORMANCE_PROFILES, shouldSuggestLowEndMode } from '../utils/performance';
import { THEME_PRESETS, getAccessibleForeground, hexToRgba } from '../utils/themeUtils';
import { getPlatformCapabilities } from '../platform/storageBridge';

interface SettingsViewProps {
  theme: ThemeSettings;
  player: PlayerSettings;
  equalizer: EqualizerSettings;
  sleepRemainingSec: number | null;
  onApplyTheme: (next: ThemeSettings) => void;
  onUpdatePlayer: (next: PlayerSettings) => void;
  onUpdateEqualizer: (next: EqualizerSettings) => void;
  onSetSleepTimer: (minutes: number | null) => void;
  onExportBackup: () => void;
  onImportBackupText: (raw: string) => boolean;
  onResetLibrary: () => void;
  onRescanMediaStore?: () => void;
  isScanningMedia?: boolean;
  lastMediaScanAt?: number | null;
}

export const SettingsView = memo(function SettingsView({
  theme,
  player,
  equalizer,
  sleepRemainingSec,
  onApplyTheme,
  onUpdatePlayer,
  onUpdateEqualizer,
  onSetSleepTimer,
  onExportBackup,
  onImportBackupText,
  onResetLibrary,
  onRescanMediaStore,
  isScanningMedia = false,
  lastMediaScanAt = null,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<ThemeSettings>(theme);
  const [statusMessage, setStatusMessage] = useState('');
  const bgInputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(theme);
  }, [theme]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const hasDraftChanges =
    draft.mode !== theme.mode ||
    draft.preset !== theme.preset ||
    draft.accentColor !== theme.accentColor ||
    draft.dynamicArtworkColor !== theme.dynamicArtworkColor ||
    draft.backgroundStyle !== theme.backgroundStyle ||
    draft.customBackgroundDataUrl !== theme.customBackgroundDataUrl;

  const caps = useMemo(() => getPlatformCapabilities(), []);
  const suggestLowEnd = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    const nav = navigator as Navigator & { deviceMemory?: number };
    return shouldSuggestLowEndMode({
      deviceMemory: nav.deviceMemory,
      hardwareConcurrency: nav.hardwareConcurrency,
      userAgent: nav.userAgent,
    });
  }, []);

  const flash = (msg: string) => {
    setStatusMessage(msg);
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setStatusMessage(''), 3200);
  };

  const handleCustomBg = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      flash('Please select a valid image file for background.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraft((prev) => ({
          ...prev,
          backgroundStyle: 'custom-image',
          customBackgroundDataUrl: reader.result as string,
        }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRestoreFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const ok = onImportBackupText(reader.result);
        flash(ok ? 'Backup restored successfully.' : 'Invalid VYBE backup JSON file.');
      }
    };
    reader.readAsText(file);
  };

  // Preview card colors computed from draft (BEFORE applying!)
  const previewBg =
    draft.mode === 'light' ? '#F4F5F7' : draft.mode === 'dark' ? '#0E1014' : '#000000';
  const previewCard =
    draft.mode === 'light' ? '#FFFFFF' : draft.mode === 'dark' ? '#161920' : '#0A0A0B';
  const previewText = draft.mode === 'light' ? '#111318' : '#F5F5F7';
  const previewMuted = draft.mode === 'light' ? '#667085' : '#A1A1AA';
  const previewAccentFg = getAccessibleForeground(draft.accentColor);

  return (
    <div className="space-y-8 max-w-4xl">
      <header className="space-y-1">
        <p className="text-xs font-medium text-[var(--vybe-text-muted)]">
          Preferences persist locally on your device
        </p>
        <h1 className="text-3xl font-extrabold tracking-tight text-[var(--vybe-text)]">Settings</h1>
      </header>

      {statusMessage && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl text-sm font-medium border vybe-border vybe-elevated text-[var(--vybe-text)]"
        >
          {statusMessage}
        </div>
      )}

      {/* THEME SYSTEM WITH LIVE PREVIEW */}
      <section className="rounded-2xl vybe-surface border vybe-border p-5 sm:p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--vybe-text)]">Themes &amp; Appearance</h2>
            <p className="text-xs text-[var(--vybe-text-secondary)] mt-0.5">
              Preview changes live before applying across VYBE.
            </p>
          </div>
          {hasDraftChanges && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDraft(theme)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium vybe-elevated text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)]"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={() => {
                  onApplyTheme(draft);
                  flash('Theme applied and saved.');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
                style={{
                  backgroundColor: draft.accentColor,
                  color: previewAccentFg,
                }}
              >
                <Check className="w-3.5 h-3.5" />
                <span>Apply theme</span>
              </button>
            </div>
          )}
        </div>

        {/* Live Preview Window */}
        <div
          data-testid="theme-preview-card"
          className="rounded-2xl p-5 border transition-colors duration-200 overflow-hidden relative"
          style={{
            backgroundColor: previewBg,
            borderColor: draft.mode === 'light' ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.1)',
            backgroundImage:
              draft.backgroundStyle === 'ambient-glow'
                ? `radial-gradient(circle at 80% 20%, ${hexToRgba(draft.accentColor, 0.25)}, transparent 55%)`
                : draft.backgroundStyle === 'custom-image' && draft.customBackgroundDataUrl
                ? `url(${draft.customBackgroundDataUrl})`
                : undefined,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        >
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div
              className="rounded-xl p-4 flex items-center gap-3.5 flex-1"
              style={{ backgroundColor: previewCard }}
            >
              <div
                className="w-12 h-12 rounded-lg shrink-0 flex items-center justify-center font-display font-extrabold text-sm"
                style={{ backgroundColor: draft.accentColor, color: previewAccentFg }}
              >
                VY
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold truncate" style={{ color: previewText }}>
                  Theme preview · {draft.mode.toUpperCase()}
                </p>
                <p className="text-xs truncate mt-0.5" style={{ color: previewMuted }}>
                  Accent {draft.accentColor}
                  {draft.dynamicArtworkColor ? ' · Dynamic artwork on' : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onApplyTheme(draft);
                flash('Theme applied and saved.');
              }}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0"
              style={{ backgroundColor: draft.accentColor, color: previewAccentFg }}
            >
              {hasDraftChanges ? 'Apply theme' : 'Active theme'}
            </button>
          </div>
        </div>

        {/* Surface Mode */}
        <div className="space-y-2">
          <span className="text-xs font-semibold text-[var(--vybe-text-secondary)]">Surface mode</span>
          <div className="grid grid-cols-3 gap-2.5">
            {([
              { id: 'amoled', label: 'AMOLED Black' },
              { id: 'dark', label: 'Dark Mode' },
              { id: 'light', label: 'Light Mode' },
            ] as Array<{ id: ThemeMode; label: string }>).map((m) => {
              const active = draft.mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, mode: m.id }))}
                  className={`px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                    active
                      ? 'border-[var(--vybe-accent)] bg-[var(--vybe-accent-soft)] text-[var(--vybe-accent)]'
                      : 'vybe-border vybe-elevated text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)]'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Accent Presets + Custom Picker */}
        <div className="space-y-2.5">
          <span className="text-xs font-semibold text-[var(--vybe-text-secondary)]">Accent color</span>
          <div className="flex flex-wrap items-center gap-2.5">
            {THEME_PRESETS.map((preset) => {
              const active = draft.preset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      preset: preset.id,
                      accentColor: preset.accentColor,
                    }))
                  }
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
                    active
                      ? 'border-[var(--vybe-text)] bg-[var(--vybe-surface-elevated)] text-[var(--vybe-text)] font-semibold'
                      : 'vybe-border vybe-elevated text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)]'
                  }`}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0"
                    style={{ backgroundColor: preset.accentColor }}
                  />
                  <span>{preset.name}</span>
                </button>
              );
            })}

            <label className="flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium border vybe-border vybe-elevated text-[var(--vybe-text)] cursor-pointer">
              <input
                type="color"
                aria-label="Custom accent color"
                value={draft.accentColor}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    preset: 'custom',
                    accentColor: e.target.value.toUpperCase(),
                  }))
                }
                className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
              />
              <span>Custom</span>
            </label>
          </div>
        </div>

        {/* Dynamic Artwork & Background Style */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl vybe-elevated cursor-pointer">
            <div>
              <p className="text-sm font-medium text-[var(--vybe-text)]">Dynamic artwork colors</p>
              <p className="text-xs text-[var(--vybe-text-secondary)]">
                Match accent hue to active album cover
              </p>
            </div>
            <input
              type="checkbox"
              checked={draft.dynamicArtworkColor}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, dynamicArtworkColor: e.target.checked }))
              }
              className="w-4 h-4 accent-[var(--vybe-accent)]"
            />
          </label>

          <div className="p-3.5 rounded-xl vybe-elevated space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[var(--vybe-text)]">Background style</span>
              <button
                type="button"
                onClick={() => bgInputRef.current?.click()}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--vybe-accent)] hover:underline"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Upload</span>
              </button>
              <input
                ref={bgInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleCustomBg(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
            <select
              value={draft.backgroundStyle}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, backgroundStyle: e.target.value as BackgroundStyle }))
              }
              aria-label="Background style"
              className="w-full px-3 py-1.5 rounded-lg text-xs vybe-surface border vybe-border text-[var(--vybe-text)]"
            >
              <option value="none">Solid clean canvas</option>
              <option value="ambient-glow">Ambient radial glow</option>
              <option value="subtle-grid">Subtle studio grid</option>
              <option value="custom-image">Custom local image</option>
            </select>
          </div>
        </div>
      </section>

      {/* PERFORMANCE PROFILES & LOW-END DEVICE MODE */}
      <section className="rounded-2xl vybe-surface border vybe-border p-5 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--vybe-text)] flex items-center gap-2">
              <Gauge className="w-5 h-5" style={{ color: 'var(--vybe-accent)' }} />
              <span>Performance Profile</span>
            </h2>
            <p className="text-xs text-[var(--vybe-text-secondary)] mt-0.5">
              Tune visual effects, animations, and memory usage for your laptop or phone.
            </p>
          </div>
          {suggestLowEnd && !player.lowEndDeviceMode && (
            <span className="text-[11px] font-medium px-2.5 py-1 rounded-lg bg-[var(--vybe-accent-soft)] text-[var(--vybe-accent)] shrink-0">
              Low-End suggested
            </span>
          )}
        </div>

        <div
          role="radiogroup"
          aria-label="Performance profile"
          className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
        >
          {PERFORMANCE_PROFILES.map((profile) => {
            const active = player.performanceProfile === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  onUpdatePlayer({
                    ...player,
                    performanceProfile: profile.id as PerformanceProfile,
                  });
                  flash(`Switched to ${profile.label} mode.`);
                }}
                className={`p-3.5 rounded-xl border text-left ${
                  active
                    ? 'border-[var(--vybe-accent)] bg-[var(--vybe-accent-soft)]'
                    : 'vybe-border vybe-elevated hover:bg-[var(--vybe-surface-hover)]'
                }`}
              >
                <p
                  className={`text-sm font-semibold ${
                    active ? 'text-[var(--vybe-accent)]' : 'text-[var(--vybe-text)]'
                  }`}
                >
                  {profile.label}
                </p>
                <p className="text-xs text-[var(--vybe-text-secondary)] mt-1 leading-snug">
                  {profile.description}
                </p>
              </button>
            );
          })}
        </div>

        <label className="flex items-start justify-between gap-4 p-4 rounded-xl vybe-elevated border vybe-border cursor-pointer">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[var(--vybe-text)]">
              Low-End Device Mode (Redmi 9A)
            </p>
            <p className="text-xs text-[var(--vybe-text-secondary)] leading-relaxed">
              Optimized for Android 10 / 2–3GB RAM / PowerVR phones: disables decorative animations,
              backdrop blurs, shadows, visualizer by default, and heavy video thumbnails while keeping
              full audio and video playback active.
            </p>
          </div>
          <input
            type="checkbox"
            aria-label="Low-End Device Mode"
            checked={player.lowEndDeviceMode}
            onChange={(e) => {
              const enabled = e.target.checked;
              onUpdatePlayer({
                ...player,
                lowEndDeviceMode: enabled,
                lowRamMode: enabled ? true : player.lowRamMode,
              });
              flash(
                enabled
                  ? 'Low-End Device Mode enabled for maximum stability.'
                  : 'Low-End Device Mode disabled.'
              );
            }}
            className="w-5 h-5 mt-0.5 shrink-0 accent-[var(--vybe-accent)]"
          />
        </label>
      </section>

      {/* PLAYER & PERFORMANCE */}
      <section className="rounded-2xl vybe-surface border vybe-border p-5 sm:p-6 space-y-5">
        <h2 className="text-lg font-bold text-[var(--vybe-text)]">Player &amp; Library Preferences</h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[var(--vybe-text-secondary)]">
              Track title display
            </span>
            <select
              aria-label="Track title display"
              value={player.titleDisplayMode}
              onChange={(e) =>
                onUpdatePlayer({
                  ...player,
                  titleDisplayMode: e.target.value as TitleDisplayMode,
                })
              }
              className="w-full px-3.5 py-2.5 rounded-xl text-sm vybe-elevated border vybe-border text-[var(--vybe-text)]"
            >
              <option value="filename">Use File Name (Default)</option>
              <option value="id3">Use ID3 Title</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[var(--vybe-text-secondary)]">
              Now Playing layout
            </span>
            <select
              value={player.layoutStyle}
              onChange={(e) =>
                onUpdatePlayer({ ...player, layoutStyle: e.target.value as PlayerLayoutStyle })
              }
              className="w-full px-3.5 py-2.5 rounded-xl text-sm vybe-elevated border vybe-border text-[var(--vybe-text)]"
            >
              <option value="centered">Centered artwork</option>
              <option value="vinyl">Spinning vinyl disc</option>
              <option value="compact">Compact minimal</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[var(--vybe-text-secondary)]">
              Visualizer style
            </span>
            <select
              value={player.visualizerStyle}
              onChange={(e) =>
                onUpdatePlayer({ ...player, visualizerStyle: e.target.value as VisualizerStyle })
              }
              className="w-full px-3.5 py-2.5 rounded-xl text-sm vybe-elevated border vybe-border text-[var(--vybe-text)]"
            >
              <option value="bars">Frequency bars</option>
              <option value="wave">Oscilloscope wave</option>
              <option value="ring">Radial ring</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {([
            {
              key: 'showFormatBadge',
              title: 'Show audio format',
              desc: 'Display MP3 / WAV / FLAC / AAC alongside tracks',
            },
            {
              key: 'lowRamMode',
              title: 'Low-RAM optimization',
              desc: 'Throttle visualizer frame rate and disable disc spin',
            },
            {
              key: 'gaplessPlayback',
              title: 'Gapless transition preference',
              desc: 'Minimize pauses between consecutive queue tracks',
            },
            {
              key: 'enableCrossfade',
              title: 'Soft start / crossfade mode',
              desc: 'Gentle transition between queued songs',
            },
            {
              key: 'autoScanOnStart',
              title: 'Auto-scan device media on launch',
              desc: 'When off, Android scans automatically only once on first launch',
            },
          ] as const).map((item) => (
            <label
              key={item.key}
              className="flex items-center justify-between gap-3 p-3.5 rounded-xl vybe-elevated cursor-pointer"
            >
              <div>
                <p className="text-sm font-medium text-[var(--vybe-text)]">{item.title}</p>
                <p className="text-xs text-[var(--vybe-text-secondary)]">{item.desc}</p>
              </div>
              <input
                type="checkbox"
                checked={player[item.key]}
                onChange={(e) => onUpdatePlayer({ ...player, [item.key]: e.target.checked })}
                className="w-4 h-4 accent-[var(--vybe-accent)]"
              />
            </label>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl vybe-elevated border vybe-border">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--vybe-text)]">Device media indexing</p>
            <p className="text-xs text-[var(--vybe-text-secondary)]">
              {lastMediaScanAt
                ? `Last scanned ${new Date(lastMediaScanAt).toLocaleString()}`
                : 'Refresh lightweight MediaStore metadata without duplicating files.'}
            </p>
          </div>
          <button
            type="button"
            disabled={isScanningMedia || !onRescanMediaStore}
            onClick={() => onRescanMediaStore?.()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold shrink-0 disabled:opacity-60"
            style={{
              backgroundColor: 'var(--vybe-accent)',
              color: 'var(--vybe-accent-fg)',
            }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isScanningMedia ? 'animate-spin' : ''}`} />
            <span>{isScanningMedia ? 'Scanning...' : 'Rescan Device Media'}</span>
          </button>
        </div>
      </section>

      {/* EQUALIZER & SLEEP TIMER */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-2xl vybe-surface border vybe-border p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--vybe-text)]">Audio Equalizer</h2>
            <button
              type="button"
              onClick={() => onUpdateEqualizer({ ...equalizer, enabled: !equalizer.enabled })}
              className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                equalizer.enabled ? '' : 'vybe-elevated text-[var(--vybe-text-secondary)]'
              }`}
              style={
                equalizer.enabled
                  ? { backgroundColor: 'var(--vybe-accent)', color: 'var(--vybe-accent-fg)' }
                  : undefined
              }
            >
              {equalizer.enabled ? 'On' : 'Off'}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.keys(DEFAULT_EQUALIZER_PRESETS).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  const gains = DEFAULT_EQUALIZER_PRESETS[preset];
                  onUpdateEqualizer({
                    enabled: true,
                    presetName: preset,
                    bands: equalizer.bands.map((b, i) => ({ ...b, gain: gains[i] ?? 0 })),
                  });
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                  equalizer.enabled && equalizer.presetName === preset
                    ? 'bg-[var(--vybe-accent-soft)] text-[var(--vybe-accent)] font-semibold'
                    : 'vybe-elevated text-[var(--vybe-text-secondary)]'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl vybe-surface border vybe-border p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--vybe-text)] flex items-center gap-2">
              <Timer className="w-4 h-4" />
              <span>Sleep Timer</span>
            </h2>
            {sleepRemainingSec !== null && (
              <span className="text-xs font-mono-num" style={{ color: 'var(--vybe-accent)' }}>
                {formatTime(sleepRemainingSec)}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {[5, 15, 30, 60].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  onSetSleepTimer(m);
                  flash(`Sleep timer set for ${m} minutes.`);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium vybe-elevated text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)]"
              >
                {m} min
              </button>
            ))}
            {sleepRemainingSec !== null && (
              <button
                type="button"
                onClick={() => onSetSleepTimer(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-red-400 vybe-elevated"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      </section>

      {/* BACKUP & RESTORE */}
      <section className="rounded-2xl vybe-surface border vybe-border p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-[var(--vybe-text)]">Backup &amp; Restore</h2>
          <p className="text-xs text-[var(--vybe-text-secondary)] mt-0.5">
            Export or restore your themes, equalizer presets, player preferences, and custom playlists locally.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              onExportBackup();
              flash('Backup JSON downloaded.');
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium vybe-elevated text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)]"
          >
            <Download className="w-4 h-4" />
            <span>Export Backup</span>
          </button>
          <button
            type="button"
            onClick={() => restoreInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium vybe-elevated text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-hover)]"
          >
            <Upload className="w-4 h-4" />
            <span>Restore Backup</span>
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              handleRestoreFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => {
              onResetLibrary();
              setDraft(theme);
              flash('Local library and settings cleared.');
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-red-400 vybe-elevated hover:bg-red-500/10 ml-auto"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Reset Local Data</span>
          </button>
        </div>
      </section>

      {/* PLATFORM ARCHITECTURE STATUS */}
      <section className="rounded-2xl vybe-surface border vybe-border p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--vybe-accent)' }} />
          <div>
            <h2 className="text-base font-bold text-[var(--vybe-text)]">100% Offline &amp; Private</h2>
            <p className="text-xs text-[var(--vybe-text-secondary)] mt-0.5 leading-relaxed">
              VYBE never streams from the internet, requires no account, and never uploads your audio or video files to any server. All files stay in browser-local IndexedDB storage.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          {[
            { label: 'IndexedDB', ok: caps.hasIndexedDB },
            { label: 'Web Audio EQ', ok: caps.hasWebAudio },
            { label: 'Media Session', ok: caps.hasMediaSession },
            { label: 'Folder Picker', ok: caps.hasDirectoryPicker },
          ].map((c) => (
            <div key={c.label} className="p-2.5 rounded-xl vybe-elevated">
              <p className="font-medium text-[var(--vybe-text)]">{c.label}</p>
              <p className="text-[11px] text-[var(--vybe-text-muted)] mt-0.5">
                {c.ok ? 'Supported' : 'Fallback ready'}
              </p>
            </div>
          ))}
        </div>

        <div className="flex items-start gap-2.5 text-xs text-[var(--vybe-text-secondary)] pt-1">
          <Smartphone className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[var(--vybe-text)]">Future Android APK Integration</p>
            <p>
              Storage and media session bridges are isolated so native Android modules can be plugged in for:{' '}
              {caps.nativeAndroidNeeded.join('; ')}.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
});
