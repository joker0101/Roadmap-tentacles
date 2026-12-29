import type { NextConfig } from 'next';

// Дата сборки (ДД.ММ.ГГГГ) фиксируется при запуске `next build`, а не хардкодится в коде.
const pad2 = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const BUILD_DATE = `${pad2(now.getDate())}.${pad2(now.getMonth() + 1)}.${now.getFullYear()}`;
// 8.2.4: дату сборки можно задать явно (TENTACLES_BUILD_DATE=ДД.ММ.ГГГГ) — для выпускного архива; по умолчанию — дата сборки.
const RELEASE_DATE = /^\d{2}\.\d{2}\.\d{4}$/.test(process.env.TENTACLES_BUILD_DATE ?? '') ? process.env.TENTACLES_BUILD_DATE! : BUILD_DATE;

const nextConfig: NextConfig = {
  poweredByHeader: false,
  env: { NEXT_PUBLIC_BUILD_DATE: RELEASE_DATE },
  ...(process.env.TENTACLES_STANDALONE === '1' ? { output: 'standalone' as const } : {}),
  async headers() {
    return [{ source: '/:path*', headers: [{ key: 'Referrer-Policy', value: 'same-origin' }, { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'X-Frame-Options', value: 'DENY' }] }];
  },
};
export default nextConfig;
