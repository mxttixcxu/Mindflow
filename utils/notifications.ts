/**
 * PWA-safe system notifications helper.
 * On Android Chrome & iOS Safari Home-Screen PWAs, calling `new Notification(...)` directly
 * throws `TypeError: Illegal constructor`. Using `ServiceWorkerRegistration.showNotification()`
 * first with a graceful fallback ensures notifications work reliably everywhere.
 */
export async function sendAppNotification(
  title: string,
  options?: NotificationOptions
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const opts: NotificationOptions = {
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    ...options,
  };

  if ('serviceWorker' in navigator) {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, opts);
        return;
      }
    } catch {
      // Fall through to window.Notification
    }
  }

  try {
    new Notification(title, opts);
  } catch {
    // Ignore environments where window.Notification constructor is disallowed
  }
}
