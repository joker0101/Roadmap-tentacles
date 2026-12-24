import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import type { Viewport } from 'next';
import { PwaRegister } from './pwa-register';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0b1420',
};

export const metadata: Metadata = {
  title: 'ТЕНТАКЛИ — дорожные карты разработки',
  description: 'ТЕНТАКЛИ — интерактивная дорожная карта в виде осьминога с совместной работой на вашем сервере.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <head>
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="ТЕНТАКЛИ" />
        <link rel="preload" href="/fonts/unbounded-800.ttf" as="font" type="font/ttf" crossOrigin="anonymous" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}<PwaRegister /></body>
    </html>
  );
}
