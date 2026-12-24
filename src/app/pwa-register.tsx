'use client';

import { useEffect } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
  interface Window {
    __tentaclesInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

/** Registers the service worker (production only) and captures the install prompt for mobile home-screen install. */
export function PwaRegister() {
  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      window.__tentaclesInstallPrompt = event as BeforeInstallPromptEvent;
      window.dispatchEvent(new CustomEvent('tentacles:install-ready'));
    };
    const onInstalled = () => {
      window.__tentaclesInstallPrompt = null;
      window.dispatchEvent(new CustomEvent('tentacles:install-ready'));
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* PWA is optional */ });
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  return null;
}
