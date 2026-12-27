import { Capacitor, registerPlugin } from '@capacitor/core';

export interface NativeQueueItem {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  artworkUri?: string;
}

export interface NativePlaybackState { available: boolean; positionMs: number; durationMs: number; isPlaying: boolean; mediaId: string; index: number; }

interface NativeMediaPlaybackPlugin {
  setQueue(options: { queue: NativeQueueItem[]; index: number; autoplay: boolean }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  seekTo(options: { positionMs: number }): Promise<void>;
  getState(): Promise<NativePlaybackState>;
  getState(): Promise<NativePlaybackState>;
}

const NativeMediaPlayback = registerPlugin<NativeMediaPlaybackPlugin>('NativeMediaPlayback');

export const isNativeMediaPlaybackAvailable = (): boolean => Capacitor.isNativePlatform();

export const nativeMediaPlayback = {
  setQueue: (queue: NativeQueueItem[], index: number, autoplay: boolean) =>
    NativeMediaPlayback.setQueue({ queue, index, autoplay }),
  play: () => NativeMediaPlayback.play(),
  pause: () => NativeMediaPlayback.pause(),
  next: () => NativeMediaPlayback.next(),
  previous: () => NativeMediaPlayback.previous(),
  seekTo: (seconds: number) =>
    NativeMediaPlayback.seekTo({ positionMs: Math.max(0, Math.round(seconds * 1000)) }),
  getState: () => NativeMediaPlayback.getState(),
};
