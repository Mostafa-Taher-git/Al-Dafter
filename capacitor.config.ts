import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.aldafter.app',
  appName: 'AL-Dafter',
  webDir: 'out/renderer',
  backgroundColor: '#191919',
  loggingBehavior: 'none',
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'disable',
    },
    LocalNotifications: {
      iconColor: '#2383e2',
    },
  },
};

export default config;
