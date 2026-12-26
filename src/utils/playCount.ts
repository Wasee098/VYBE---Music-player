import type { AudioTrack } from '../types/media';

/**
 * Pure play-count qualification logic:
 * - A play qualifies after listening for at least 30 seconds,
 *   OR at least 50% of the track's duration for tracks shorter than 60 seconds.
 * - Pausing, resuming, or seeking does NOT inflate accumulated listening time.
 */
export const MIN_PLAY_SECONDS = 30;
export const SHORT_TRACK_THRESHOLD_SECONDS = 60;
export const SHORT_TRACK_RATIO = 0.5;
export const MAX_VALID_TICK_DELTA_SECONDS = 2.5;

export interface PlaySessionState {
  trackId: string | null;
  lastTime: number;
  accumulatedSeconds: number;
  qualified: boolean;
}

export function createPlaySession(trackId: string | null = null, initialTime = 0): PlaySessionState {
  return {
    trackId,
    lastTime: Number.isFinite(initialTime) && initialTime >= 0 ? initialTime : 0,
    accumulatedSeconds: 0,
    qualified: false,
  };
}

export function getQualifyingPlayThreshold(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return MIN_PLAY_SECONDS;
  }
  if (durationSeconds < SHORT_TRACK_THRESHOLD_SECONDS) {
    return Math.max(1, durationSeconds * SHORT_TRACK_RATIO);
  }
  return MIN_PLAY_SECONDS;
}

/**
 * Advances play-session tracking on an audio timeupdate event.
 * Ignores backward seeks, large forward seeks (> 2.5s), and paused states.
 * Returns `shouldIncrement: true` at most once per qualifying session.
 */
export function advancePlaySession(
  state: PlaySessionState,
  trackId: string,
  currentTime: number,
  durationSeconds: number,
  isPlaying: boolean
): { nextState: PlaySessionState; shouldIncrement: boolean } {
  if (state.trackId !== trackId) {
    return {
      nextState: createPlaySession(trackId, currentTime),
      shouldIncrement: false,
    };
  }

  if (!Number.isFinite(currentTime) || currentTime < 0) {
    return { nextState: state, shouldIncrement: false };
  }

  if (!isPlaying) {
    return {
      nextState: { ...state, lastTime: currentTime },
      shouldIncrement: false,
    };
  }

  const delta = currentTime - state.lastTime;
  const validDelta = delta > 0 && delta <= MAX_VALID_TICK_DELTA_SECONDS ? delta : 0;
  const accumulatedSeconds = state.accumulatedSeconds + validDelta;
  const threshold = getQualifyingPlayThreshold(durationSeconds);
  const justQualified = !state.qualified && accumulatedSeconds >= threshold;

  return {
    nextState: {
      trackId,
      lastTime: currentTime,
      accumulatedSeconds,
      qualified: state.qualified || justQualified,
    },
    shouldIncrement: justQualified,
  };
}

/**
 * Updates `lastTime` after an explicit seek without adding listening seconds.
 */
export function markSessionSeek(state: PlaySessionState, seekTime: number): PlaySessionState {
  return {
    ...state,
    lastTime: Number.isFinite(seekTime) && seekTime >= 0 ? seekTime : 0,
  };
}

/**
 * Ranks tracks by play count descending, breaking ties by most recently played.
 */
export function getOftenPlayedTracks(tracks: AudioTrack[], limit = 10): AudioTrack[] {
  return [...tracks]
    .filter((t) => (t.playCount ?? 0) > 0)
    .sort((a, b) => {
      const diff = (b.playCount ?? 0) - (a.playCount ?? 0);
      if (diff !== 0) return diff;
      return (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0);
    })
    .slice(0, Math.max(1, limit));
}

export function formatPlayCount(count: number): string {
  const safe = Math.max(0, Math.floor(count || 0));
  return `${safe} ${safe === 1 ? 'play' : 'plays'}`;
}
