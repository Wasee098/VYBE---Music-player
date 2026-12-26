import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  normalizePerformanceProfile,
  paginateItems,
  resolveEffectivePerfConfig,
  shouldSuggestLowEndMode,
} from './performance';
import {
  createBackupPayload,
  DEFAULT_EQUALIZER_SETTINGS,
  DEFAULT_PLAYER_SETTINGS,
  validateBackupPayload,
} from './backup';
import { DEFAULT_THEME_SETTINGS } from './themeUtils';

describe('performance helpers', () => {
  it('normalizes valid performance profiles and falls back to balanced', () => {
    assert.equal(normalizePerformanceProfile('battery-saver'), 'battery-saver');
    assert.equal(normalizePerformanceProfile('balanced'), 'balanced');
    assert.equal(normalizePerformanceProfile('performance'), 'performance');
    assert.equal(normalizePerformanceProfile('ultra'), 'balanced');
    assert.equal(normalizePerformanceProfile(undefined), 'balanced');
    assert.equal(normalizePerformanceProfile(null), 'balanced');
  });

  it('resolves balanced defaults without low-end override', () => {
    const cfg = resolveEffectivePerfConfig('balanced', false, false);
    assert.equal(cfg.profile, 'balanced');
    assert.equal(cfg.lowEndActive, false);
    assert.equal(cfg.dataPerfAttr, 'balanced');
    assert.equal(cfg.enableBlur, true);
    assert.equal(cfg.enableAnimations, true);
    assert.equal(cfg.enableVisualizer, true);
    assert.equal(cfg.enableDynamicAccent, true);
    assert.equal(cfg.extractVideoThumbnails, true);
    assert.equal(cfg.showVideoThumbnails, true);
    assert.equal(cfg.pageSize, 50);
  });

  it('tightens balanced config when lowRamMode is enabled', () => {
    const cfg = resolveEffectivePerfConfig('balanced', false, true);
    assert.equal(cfg.enableBlur, false);
    assert.equal(cfg.enableAnimations, false);
    assert.equal(cfg.enableVinylSpin, false);
    assert.equal(cfg.enableHoverScale, false);
    assert.equal(cfg.useMinimalShadows, true);
    assert.equal(cfg.visualizerFps, 12);
    assert.equal(cfg.timeUpdateMinIntervalMs, 500);
    assert.equal(cfg.pageSize, 35);
  });

  it('resolves battery-saver and performance profiles accurately', () => {
    const saver = resolveEffectivePerfConfig('battery-saver', false, false);
    assert.equal(saver.dataPerfAttr, 'battery-saver');
    assert.equal(saver.enableBlur, false);
    assert.equal(saver.enableAnimations, false);
    assert.equal(saver.enableDynamicAccent, false);
    assert.equal(saver.visualizerFps, 10);
    assert.equal(saver.showVideoThumbnails, true);

    const perf = resolveEffectivePerfConfig('performance', false, false);
    assert.equal(perf.dataPerfAttr, 'performance');
    assert.equal(perf.enableBlur, false);
    assert.equal(perf.enableAnimations, false);
    assert.equal(perf.enableVisualizer, true);
    assert.equal(perf.enableVinylSpin, false);
    assert.equal(perf.showVideoThumbnails, true);
    assert.equal(perf.pageSize, 40);
  });

  it('forces extreme savings when lowEndDeviceMode (Redmi 9A) is enabled', () => {
    const cfg = resolveEffectivePerfConfig('balanced', true, false);
    assert.equal(cfg.lowEndActive, true);
    assert.equal(cfg.dataPerfAttr, 'performance');
    assert.equal(cfg.enableBlur, false);
    assert.equal(cfg.enableAnimations, false);
    assert.equal(cfg.enableVisualizer, false);
    assert.equal(cfg.enableVinylSpin, false);
    assert.equal(cfg.enableDynamicAccent, false);
    assert.equal(cfg.enableHoverScale, false);
    assert.equal(cfg.useMinimalShadows, true);
    assert.equal(cfg.useSimpleBackground, true);
    assert.equal(cfg.extractVideoThumbnails, false);
    assert.equal(cfg.showVideoThumbnails, false);
    assert.equal(cfg.timeUpdateMinIntervalMs, 750);
    assert.equal(cfg.pageSize, 25);
  });

  it('detects low-end Android / Redmi 9A hints accurately', () => {
    assert.equal(shouldSuggestLowEndMode({ deviceMemory: 2 }), true);
    assert.equal(shouldSuggestLowEndMode({ deviceMemory: 3 }), true);
    assert.equal(
      shouldSuggestLowEndMode({
        deviceMemory: 4,
        userAgent: 'Mozilla/5.0 (Linux; Android 10; M2006C3LG) AppleWebKit/537.36',
      }),
      true
    );
    assert.equal(
      shouldSuggestLowEndMode({
        userAgent: 'Mozilla/5.0 (Linux; Android 10; Redmi 9A) AppleWebKit/537.36',
      }),
      true
    );
    assert.equal(
      shouldSuggestLowEndMode({
        deviceMemory: 8,
        hardwareConcurrency: 8,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0',
      }),
      false
    );
  });

  it('paginates lists cleanly across boundary sizes', () => {
    const items = [1, 2, 3, 4, 5];
    assert.deepEqual(paginateItems(items, 10), {
      visible: [1, 2, 3, 4, 5],
      hasMore: false,
      remaining: 0,
    });
    assert.deepEqual(paginateItems(items, 5), {
      visible: [1, 2, 3, 4, 5],
      hasMore: false,
      remaining: 0,
    });
    assert.deepEqual(paginateItems(items, 3), {
      visible: [1, 2, 3],
      hasMore: true,
      remaining: 2,
    });
    assert.deepEqual(paginateItems(items, 0), {
      visible: [1],
      hasMore: true,
      remaining: 4,
    });
  });

  it('round-trips performance settings in backup and migrates legacy backups', () => {
    const payload = createBackupPayload(
      DEFAULT_THEME_SETTINGS,
      {
        ...DEFAULT_PLAYER_SETTINGS,
        performanceProfile: 'battery-saver',
        lowEndDeviceMode: true,
      },
      DEFAULT_EQUALIZER_SETTINGS,
      []
    );
    const restored = validateBackupPayload(JSON.stringify(payload));
    assert.ok(restored);
    assert.equal(restored.player.performanceProfile, 'battery-saver');
    assert.equal(restored.player.lowEndDeviceMode, true);

    // Legacy backup omitting performanceProfile and lowEndDeviceMode
    const legacyJson = JSON.stringify({
      version: 1,
      exportedAt: Date.now(),
      app: 'VYBE',
      theme: DEFAULT_THEME_SETTINGS,
      player: {
        layoutStyle: 'centered',
        visualizerStyle: 'bars',
      },
      equalizer: DEFAULT_EQUALIZER_SETTINGS,
      playlists: [],
    });
    const migrated = validateBackupPayload(legacyJson);
    assert.ok(migrated);
    assert.equal(migrated.player.performanceProfile, 'balanced');
    assert.equal(migrated.player.lowEndDeviceMode, false);
  });
});
