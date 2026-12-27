import { Capacitor, registerPlugin } from '@capacitor/core';
import type { RepeatMode } from '../types/media';

export interface NativeQueueItem {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  artworkUri?: string;
  artworkDataBase64?: string;
}

export interface NativePlaybackState {
  available: boolean;
  positionMs: number;
  durationMs: number;
  isPlaying: boolean;
  mediaId: string;
  index: number;
  repeatMode?: RepeatMode;
  shuffleEnabled?: boolean;
}

export interface NotificationPermissionResult {
  granted: boolean;
  notRequired?: boolean;
}

interface NativeMediaPlaybackPlugin {
  setQueue(options: {
    queue: NativeQueueItem[];
    index: number;
    autoplay: boolean;
    positionMs?: number;
    repeatMode?: RepeatMode;
    shuffle?: boolean;
  }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  stop(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  seekTo(options: { positionMs: number }): Promise<void>;
  setRepeatMode(options: { mode: RepeatMode }): Promise<void>;
  setShuffleMode(options: { enabled: boolean }): Promise<void>;
  requestNotificationPermission(): Promise<NotificationPermissionResult>;
  getState(): Promise<NativePlaybackState>;
}

const NativeMediaPlayback = registerPlugin<NativeMediaPlaybackPlugin>('NativeMediaPlayback');

export const isNativeMediaPlaybackAvailable = (): boolean => Capacitor.isNativePlatform();

export const nativeMediaPlayback = {
  setQueue: (
    queue: NativeQueueItem[],
    index: number,
    autoplay: boolean,
    options?: { positionMs?: number; repeatMode?: RepeatMode; shuffle?: boolean }
  ) =>
    NativeMediaPlayback.setQueue({
      queue,
      index,
      autoplay,
      positionMs: options?.positionMs ? Math.max(0, Math.round(options.positionMs)) : 0,
      repeatMode: options?.repeatMode ?? 'off',
      shuffle: options?.shuffle ?? false,
    }),
  play: () => NativeMediaPlayback.play(),
  pause: () => NativeMediaPlayback.pause(),
  stop: () => NativeMediaPlayback.stop(),
  next: () => NativeMediaPlayback.next(),
  previous: () => NativeMediaPlayback.previous(),
  seekTo: (seconds: number) =>
    NativeMediaPlayback.seekTo({ positionMs: Math.max(0, Math.round(seconds * 1000)) }),
  setRepeatMode: (mode: RepeatMode) => NativeMediaPlayback.setRepeatMode({ mode }),
  setShuffleMode: (enabled: boolean) => NativeMediaPlayback.setShuffleMode({ enabled }),
  requestNotificationPermission: () => NativeMediaPlayback.requestNotificationPermission(),
  getState: () => NativeMediaPlayback.getState(),
};
