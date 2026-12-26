import { useSyncExternalStore } from 'react';

export interface PlaybackTimeSnapshot {
  currentTime: number;
  duration: number;
}

export class PlaybackTimeStore {
  private snapshot: PlaybackTimeSnapshot = { currentTime: 0, duration: 0 };
  private listeners = new Set<() => void>();

  getSnapshot = (): PlaybackTimeSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  setTime(time: number): void {
    const safe = Number.isFinite(time) && time >= 0 ? time : 0;
    if (Math.abs(safe - this.snapshot.currentTime) < 0.05 && safe !== 0) return;
    this.snapshot = { ...this.snapshot, currentTime: safe };
    this.emit();
  }

  setDuration(duration: number): void {
    const safe = Number.isFinite(duration) && duration >= 0 ? duration : 0;
    if (Math.abs(safe - this.snapshot.duration) < 0.05 && safe !== 0) return;
    this.snapshot = { ...this.snapshot, duration: safe };
    this.emit();
  }

  reset(duration = 0): void {
    const safe = Number.isFinite(duration) && duration >= 0 ? duration : 0;
    if (this.snapshot.currentTime === 0 && this.snapshot.duration === safe) return;
    this.snapshot = { currentTime: 0, duration: safe };
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export function usePlaybackTime(store: PlaybackTimeStore): PlaybackTimeSnapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
