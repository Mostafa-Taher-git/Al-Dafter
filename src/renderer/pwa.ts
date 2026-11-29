import { Capacitor } from '@capacitor/core';
import { registerOtaClient, requestOtaCheck } from './ota';

export function registerPwa(): void {
  if (Capacitor.isNativePlatform()) return;
  if (!('serviceWorker' in navigator) || window.location.protocol !== 'https:') return;
  if (window.alDafter) return;
  registerOtaClient();
  void navigator.serviceWorker.register('/sw.js').then(() => requestOtaCheck()).catch(() => undefined);
}
