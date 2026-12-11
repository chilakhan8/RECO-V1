import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.recopro.music',
  appName: 'RECO Pro',
  webDir: 'dist',
  server: {
    // Load live RECO Pro backend & real-time services directly inside the native Android app
    url: 'https://reco-pro.ai.studio',
    cleartext: false,
    androidScheme: 'https',
    allowNavigation: [
      'reco-pro.ai.studio',
      '*.ai.studio',
      '*.firebaseapp.com',
      'accounts.google.com',
      '*.google.com',
      '*.youtube.com',
      '*.ytimg.com',
    ],
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0A0A0C',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
