// iPhone / browser version: offline install. Does nothing inside the Android app.
export const inNativeApp = () => !!(window.BoreLabNative || window.BoreLabDrive);
export function startPwa() {
  if (inNativeApp()) return;
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
}
