import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { MetadataRoute } from 'next';

/** PNG попадают в манифест, только если лежат в public/icons: из-за ссылки на отсутствующий значок браузер не предлагает установку. */
const PNG: Array<[string, string, 'any' | 'maskable']> = [['icon-192.png', '192x192', 'any'], ['icon-512.png', '512x512', 'any'], ['icon-512.png', '512x512', 'maskable']];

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
      ...PNG.filter(([name]) => existsSync(join(process.cwd(), 'public', 'icons', name))).map(([name, sizes, purpose]) => ({ src: `/icons/${name}`, sizes, type: 'image/png', purpose })),
      { src: '/icons/tentacles-logo.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  };
}
