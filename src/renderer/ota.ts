import { Capacitor } from '@capacitor/core';
import { api } from './api';

let readyVersion: string | null = null;
let pendingVersion: string | null = null;
let reloading = false;
let applying = false;

function reloadWhenSafe(): void {
  if (!readyVersion || reloading || document.visibilityState !== 'hidden') return;
  reloading = true;
  window.dispatchEvent(new Event('al-dafter:flush-blocks'));
  window.setTimeout(() => window.location.reload(), 250);
}

async function backupBeforeUpdate(): Promise<void> {
  window.dispatchEvent(new Event('al-dafter:flush-blocks'));
  await api.backup();
  await new Promise((resolve) => window.setTimeout(resolve, 50));
}

async function applyPendingUpdate(): Promise<void> {
  if (!pendingVersion || applying || !('serviceWorker' in navigator)) return;
  applying = true;
  try {
    await backupBeforeUpdate();
    const registration = await navigator.serviceWorker.ready;
    registration.active?.postMessage({ type: 'AL_DAFTER_OTA_APPLY' });
  } catch (error) {
    pendingVersion = null;
    window.dispatchEvent(new CustomEvent('al-dafter:ota-error', {
      detail: { message: error instanceof Error ? error.message : String(error) },
    }));
  } finally {
    applying = false;
  }
}

export function registerOtaClient(): void {
  if (Capacitor.isNativePlatform() || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'AL_DAFTER_OTA_READY') {
      pendingVersion = typeof event.data.version === 'string' ? event.data.version : null;
      void applyPendingUpdate();
    }
    if (event.data?.type === 'AL_DAFTER_OTA_APPLIED') {
      readyVersion = typeof event.data.version === 'string' ? event.data.version : pendingVersion;
      pendingVersion = null;
      window.dispatchEvent(new CustomEvent('al-dafter:ota-ready', { detail: { version: readyVersion } }));
      reloadWhenSafe();
    }
    if (event.data?.type === 'AL_DAFTER_OTA_ERROR') {
      pendingVersion = null;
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

export async function requestOtaRollback(): Promise<void> {
  if (Capacitor.isNativePlatform() || !('serviceWorker' in navigator)) return;
  await backupBeforeUpdate();
  const registration = await navigator.serviceWorker.ready;
  registration.active?.postMessage({ type: 'AL_DAFTER_OTA_ROLLBACK' });
}
