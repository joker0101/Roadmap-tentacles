import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ТЕНТАКЛИ — дорожные карты',
    short_name: 'ТЕНТАКЛИ',
    description: 'Интерактивная дорожная карта в виде осьминога с совместной работой на вашем сервере.',
    id: '/',
    start_url: '/',
    scope: '/',
    orientation: 'any',
    categories: ['productivity', 'business'],
    display: 'standalone',
    background_color: '#0b1420',
    theme_color: '#0b1420',
    lang: 'ru',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
