import React, { useEffect, useState } from 'react';
import { ExternalLink, Play, X } from 'lucide-react';
import type { ThemeDef } from '../types/mindmap';
import {
  providerColor,
  providerLabel,
  type VideoLink,
} from '../utils/videoEmbeds';

interface VideoEmbedCardProps {
  link: VideoLink;
  theme: ThemeDef;
}

interface VideoMeta {
  title?: string;
  author?: string;
  thumbnail?: string | null;
}

const metaCache = new Map<string, VideoMeta>();

async function fetchVideoMeta(link: VideoLink): Promise<VideoMeta> {
  const key = `${link.provider}:${link.id}`;
  const cached = metaCache.get(key);
  if (cached) return cached;

  const tryOembed = async (endpoint: string): Promise<VideoMeta | null> => {
    try {
      const res = await fetch(endpoint, { mode: 'cors' });
      if (!res.ok) return null;
      const data = (await res.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
      if (!data || (!data.title && !data.thumbnail_url)) return null;
      return {
        title: data.title,
        author: data.author_name,
        thumbnail: data.thumbnail_url ?? null,
      };
    } catch {
      return null;
    }
  };

  let meta: VideoMeta | null = null;

  if (link.provider === 'youtube') {
    meta = await tryOembed(`https://www.youtube.com/oembed?url=${encodeURIComponent(link.url)}&format=json`);
  } else if (link.provider === 'rutube') {
    meta =
      (await tryOembed(`https://rutube.ru/api/oembed/?url=${encodeURIComponent(link.url)}&format=json`)) ||
      (await tryOembed(`https://noembed.com/embed?url=${encodeURIComponent(link.url)}`));
  } else if (link.provider === 'vk') {
    meta =
      (await tryOembed(`https://vkvideo.ru/oembed?url=${encodeURIComponent(link.url)}`)) ||
      (await tryOembed(`https://noembed.com/embed?url=${encodeURIComponent(link.url)}`));
  }

  if (!meta) meta = await tryOembed(`https://noembed.com/embed?url=${encodeURIComponent(link.url)}`);

  const finalMeta: VideoMeta = meta || {};
  // keep provider thumbnail fallback
  if (!finalMeta.thumbnail && link.thumbUrl) finalMeta.thumbnail = link.thumbUrl;
  metaCache.set(key, finalMeta);
  return finalMeta;
}

export const VideoEmbedCard: React.FC<VideoEmbedCardProps> = ({ link, theme }) => {
  const [meta, setMeta] = useState<VideoMeta>(() => metaCache.get(`${link.provider}:${link.id}`) || {});
  const [open, setOpen] = useState(false);
  const [thumbError, setThumbError] = useState(false);
  const [playerError, setPlayerError] = useState(false);
  const [useFallbackPlayer, setUseFallbackPlayer] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchVideoMeta(link).then((m) => {
      if (alive) setMeta(m);
    });
    return () => { alive = false; };
  }, [link]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const thumb = !thumbError ? (meta.thumbnail ?? link.thumbUrl) : null;
  const title = meta.title || `Видео на ${providerLabel(link.provider)}`;
  const pColor = providerColor(link.provider);
  const fallbackEmbedUrl = link.provider === 'youtube'
    ? `https://www.youtube.com/embed/${link.id}?autoplay=1&rel=0`
    : null;
  const playerSrc = useFallbackPlayer && fallbackEmbedUrl ? fallbackEmbedUrl : link.embedUrl;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex w-full items-center gap-3 rounded-xl border p-2 text-left transition-all duration-200 hover:-translate-y-[1px]"
        style={{
          borderColor: `${pColor}55`,
          backgroundColor: theme.isDark ? 'rgba(8, 14, 26, 0.72)' : 'rgba(255,255,255,0.75)',
          boxShadow: `0 8px 20px ${pColor}12`,
        }}
        title={`Открыть видео: ${title}`}
      >
        <div
          className="relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border"
          style={{ borderColor: `${pColor}40`, backgroundColor: '#050b14' }}
        >
          {thumb ? (
            <img
              src={thumb}
              alt=""
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
              loading="lazy"
              onError={() => setThumbError(true)}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ background: `linear-gradient(135deg, ${pColor}33, #0b1322)` }}>
              <Play className="h-5 w-5" style={{ color: pColor }} />
            </div>
          )}
          <div className="absolute inset-0 flex items-center justify-center bg-black/20 transition-colors group-hover:bg-black/10">
            <span
              className="flex h-7 w-7 items-center justify-center rounded-full border border-white/30 bg-black/45 text-white shadow-md backdrop-blur-[2px] transition-transform duration-200 group-hover:scale-110"
            >
              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
            </span>
          </div>
          <span
            className="absolute bottom-1 left-1 rounded px-1 py-0.5 font-mono text-[7px] font-bold uppercase tracking-wide text-white"
            style={{ backgroundColor: `${pColor}dd` }}
          >
            {providerLabel(link.provider)}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-[11px] font-semibold leading-snug" style={{ color: theme.text }}>
            {title}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[10px]" style={{ color: theme.textMuted }}>
            <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: pColor }} />
            <span>{providerLabel(link.provider)}</span>
            <span className="opacity-50">·</span>
            <span className="truncate">{meta.author || 'Нажмите, чтобы открыть'}</span>
          </div>
        </div>
      </button>

      {open && (
        <div
          data-testid="video-embed-modal"
          className="animate-fade-in fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setOpen(false)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            className="animate-pop-in relative w-full max-w-4xl overflow-hidden rounded-2xl border shadow-2xl"
            style={{
              borderColor: `${pColor}55`,
              backgroundColor: theme.isDark ? '#0b1322' : '#f8fafc',
              boxShadow: `0 24px 80px rgba(0,0,0,0.6), 0 0 0 1px ${pColor}22`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex items-center justify-between gap-3 border-b px-4 py-3"
              style={{ borderColor: theme.border, backgroundColor: theme.isDark ? 'rgba(15,23,42,0.8)' : 'rgba(255,255,255,0.9)' }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wide text-white"
                    style={{ backgroundColor: pColor }}
                  >
                    <Play className="h-2.5 w-2.5 fill-current" />
                    {providerLabel(link.provider)}
                  </span>
                  <span className="text-[10px]" style={{ color: theme.textMuted }}>
                    встроенный плеер
                  </span>
                </div>
                <h3 className="mt-1 truncate text-sm font-semibold" style={{ color: theme.text }} title={title}>
                  {title}
                </h3>
              </div>
              <div className="flex items-center gap-1.5">
                <a
                  href={link.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors hover:bg-sky-500/10"
                  style={{ borderColor: theme.border, color: theme.textMuted }}
                  title="Открыть на платформе"
                  onClick={(e) => e.stopPropagation()}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Открыть</span>
                </a>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg border p-1.5 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
                  style={{ borderColor: theme.border, color: theme.textMuted }}
                  aria-label="Закрыть видео"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="relative w-full bg-black" style={{ aspectRatio: '16 / 9' }}>
              <iframe
                key={playerSrc}
                src={playerSrc}
                title={title}
                className="absolute inset-0 h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                onError={() => setPlayerError(true)}
              />
              {playerError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/90 p-6 text-center">
                  <p className="max-w-md text-sm text-slate-200">
                    Встроенный плеер не смог загрузить видео. Откройте его напрямую на платформе.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white"
                      style={{ backgroundColor: pColor }}
                    >
                      <ExternalLink className="h-4 w-4" />
                      Открыть {providerLabel(link.provider)}
                    </a>
                    {fallbackEmbedUrl && !useFallbackPlayer && (
                      <button
                        type="button"
                        onClick={() => { setPlayerError(false); setUseFallbackPlayer(true); }}
                        className="rounded-lg border border-slate-600 px-4 py-2 text-xs text-slate-200 hover:bg-white/10"
                      >
                        Попробовать другой плеер
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5" style={{ borderColor: theme.border }}>
              <span className="text-[10px]" style={{ color: theme.textMuted }}>
                Если плеер заблокирован, используйте прямую ссылку.
              </span>
              <a
                href={link.url}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:text-sky-200"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Открыть оригинал
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
