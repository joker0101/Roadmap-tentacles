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
      void navigator.serviceWorker.register('/app-sw.js', { scope: '/', updateViaCache: 'none' }).then(() => navigator.serviceWorker.ready).then((reg) => {
        // Файлы, загруженные до запуска воркера, тоже нужны без сети. Чуть позже — чтобы не мешать открытию карты.
        const keep = () => reg.active?.postMessage({ type: 'keep', urls: [...new Set([...performance.getEntriesByType('resource').map((e) => e.name), ...[...document.querySelectorAll<HTMLElement>('script[src], link[rel="stylesheet"]')].map((e) => (e as HTMLScriptElement).src || (e as unknown as HTMLLinkElement).href)])].filter((u) => u.startsWith(location.origin)) });
        setTimeout(keep, 1500); setTimeout(keep, 15_000);
      }).catch(() => { /* PWA is optional */ });
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  return null;
}
