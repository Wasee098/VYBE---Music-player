import type { AudioTrack } from '../types/media';

interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeekTo: (time: number) => void;
}

export function updateMediaSessionMetadata(track: AudioTrack | null): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  if (!track) {
    navigator.mediaSession.metadata = null;
    return;
  }
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork: track.artworkUrl
        ? [{ src: track.artworkUrl, sizes: '512x512', type: 'image/jpeg' }]
        : [],
    });
  } catch {
    // ignore unsupported platforms
  }
}

export function bindMediaSessionHandlers(handlers: MediaSessionHandlers): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const safeSet = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
    try {
      ms.setActionHandler(action, fn);
    } catch {
      // action unsupported on this browser
    }
  };
  safeSet('play', handlers.onPlay);
  safeSet('pause', handlers.onPause);
  safeSet('nexttrack', handlers.onNext);
  safeSet('previoustrack', handlers.onPrevious);
  safeSet('seekto', (details) => {
    if (typeof details.seekTime === 'number') {
      handlers.onSeekTo(details.seekTime);
    }
  });
}

export function clearMediaSession(): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  try {
    ms.metadata = null;
    ms.playbackState = 'none';
  } catch {
    // ignore unsupported platforms
  }
  const actions: MediaSessionAction[] = ['play', 'pause', 'nexttrack', 'previoustrack', 'seekto'];
  for (const action of actions) {
    try {
      ms.setActionHandler(action, null);
    } catch {
      // ignore unsupported action
    }
  }
}

export function updateMediaSessionPlaybackState(isPlaying: boolean): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  } catch {
    // ignore
  }
}
