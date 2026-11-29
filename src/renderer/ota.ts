import { Capacitor } from '@capacitor/core';

let readyVersion: string | null = null;
let reloading = false;

function reloadWhenSafe(): void {
  if (!readyVersion || reloading || document.visibilityState !== 'hidden') return;
  reloading = true;
  window.dispatchEvent(new Event('al-dafter:flush-blocks'));
  window.setTimeout(() => window.location.reload(), 250);
}

export function registerOtaClient(): void {
  if (Capacitor.isNativePlatform() || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'AL_DAFTER_OTA_READY') {
      readyVersion = typeof event.data.version === 'string' ? event.data.version : null;
      window.dispatchEvent(new CustomEvent('al-dafter:ota-ready', { detail: { version: readyVersion } }));
      reloadWhenSafe();
    }
    if (event.data?.type === 'AL_DAFTER_OTA_ERROR') {
      window.dispatchEvent(new CustomEvent('al-dafter:ota-error', { detail: { message: String(event.data.message ?? 'OTA update failed.') } }));
    }
    if (event.data?.type === 'AL_DAFTER_OTA_ROLLED_BACK') {
      readyVersion = null;
      window.location.reload();
    }
  });
  document.addEventListener('visibilitychange', reloadWhenSafe);
  window.addEventListener('online', requestOtaCheck);
}

export function requestOtaCheck(): void {
  if (Capacitor.isNativePlatform() || !('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.ready.then((registration) => {
    registration.active?.postMessage({ type: 'AL_DAFTER_OTA_CHECK' });
  }).catch(() => undefined);
}

export function requestOtaRollback(): void {
  if (Capacitor.isNativePlatform() || !('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.ready.then((registration) => {
    registration.active?.postMessage({ type: 'AL_DAFTER_OTA_ROLLBACK' });
  }).catch(() => undefined);
}
