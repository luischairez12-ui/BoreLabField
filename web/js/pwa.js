// iPhone / browser version: offline install and keeping data on the phone.
// Does nothing inside the Android app, which has its own files and storage.

export const inNativeApp = () => !!(window.BoreLabNative || window.BoreLabDrive);
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const installed = () => !!(window.navigator.standalone || window.matchMedia?.('(display-mode: standalone)').matches);

let persisted = null;
export const storageKept = () => persisted;

export function startPwa() {
  if (inNativeApp()) return;
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* runs online-only without it */ });
  }
  // Ask the browser to never clear this app's data to make room. iPhone home-screen apps
  // are kept anyway; this covers other browsers too.
  navigator.storage?.persist?.().then((v) => { persisted = v; }).catch(() => {});
}
