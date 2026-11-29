/**
 * Lightweight Media Session Sync (Zero-Lag).
 *
 * Updates iOS Lock Screen / Control Center / Dynamic Island (when leaving the app with
 * MindFlow ambient audio playing) ONLY on state transitions (play / pause / mode change),
 * never per-second — eliminating WebKit image re-fetching and lag on iPhone.
 */

export interface LiveTimerMeta {
  modeLabel: string;
  taskTitle?: string;
  isActive: boolean;
  totalSeconds: number;
  timeLeft: number;
}

let lastMetaKey = '';

export function syncMediaSessionOnStateChange(
  meta: LiveTimerMeta,
  handlers: { onPlay: () => void; onPause: () => void; onStop?: () => void }
): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

  try {
    const ms = navigator.mediaSession;
    const nextKey = `${meta.modeLabel}|${meta.taskTitle || ''}`;

    // Only build MediaMetadata when title/mode actually changes (never every second!)
    if (nextKey !== lastMetaKey && typeof MediaMetadata !== 'undefined') {
      lastMetaKey = nextKey;
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      ms.metadata = new MediaMetadata({
        title: `MindFlow · ${meta.modeLabel}`,
        artist: meta.taskTitle || 'Focus Session',
        album: 'Second Brain OS',
        artwork: [
          { src: `${origin}/icons/icon-192.png`, sizes: '192x192', type: 'image/png' },
          { src: `${origin}/icons/icon-512.png`, sizes: '512x512', type: 'image/png' },
        ],
      });
    }

    ms.playbackState = meta.isActive ? 'playing' : 'paused';

    // Set position state once on transition — iOS natively animates progress smoothly at 1x!
    if (typeof ms.setPositionState === 'function' && meta.totalSeconds > 0) {
      const duration = Math.max(1, meta.totalSeconds);
      const elapsed = Math.max(0, Math.min(duration, duration - meta.timeLeft));
      try {
        ms.setPositionState({
          duration,
          playbackRate: meta.isActive ? 1 : 0,
          position: elapsed,
        });
      } catch {
        // ignore unsupported state
      }
    }

    try {
      ms.setActionHandler('play', handlers.onPlay);
      ms.setActionHandler('pause', handlers.onPause);
      if (handlers.onStop) ms.setActionHandler('stop', handlers.onStop);
    } catch {
      // ignore
    }
  } catch {
    // ignore
  }
}

export function clearMediaSessionTimer(): void {
  lastMetaKey = '';
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = 'none';
    navigator.mediaSession.metadata = null;
  } catch {
    // ignore
  }
}
