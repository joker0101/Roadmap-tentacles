export type VideoProvider = 'youtube' | 'rutube' | 'vk';

export interface VideoLink {
  provider: VideoProvider;
  id: string;
  url: string;
  embedUrl: string;
  thumbUrl: string | null;
}

const YT_RE =
  /(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,12})(?:[?&][^\s]*)?/i;
const RUTUBE_RE =
  /(?:https?:\/\/)?(?:www\.)?rutube\.ru\/(?:video|play\/embed)\/([A-Za-z0-9]+)\/?(?:\?[^\s]*)?/i;
const VK_RE =
  /(?:https?:\/\/)?(?:www\.)?(?:vkvideo\.ru|vk\.com)\/(?:video(-?\d+_\d+)|clip(-?\d+_\d+))(?:[^\s]*)?/i;
// Also support vk.com/video_ext.php?oid=...&id=...
const VK_EXT_RE =
  /(?:https?:\/\/)?(?:www\.)?vk\.com\/video_ext\.php\?([^\s]+)/i;

function cleanUrl(u: string): string {
  return u.replace(/[),.;]+$/, '');
}

export function parseVideoUrl(raw: string): VideoLink | null {
  const u = cleanUrl(raw.trim());
  const yt = u.match(YT_RE);
  if (yt) {
    const id = yt[1];
    return {
      provider: 'youtube',
      id,
      url: `https://www.youtube.com/watch?v=${id}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1`,
      thumbUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    };
  }

  const rt = u.match(RUTUBE_RE);
  if (rt) {
    const id = rt[1];
    return {
      provider: 'rutube',
      id,
      url: `https://rutube.ru/video/${id}/`,
      embedUrl: `https://rutube.ru/play/embed/${id}/?autoplay=1`,
      // rutube thumbnail endpoint redirects to actual image
      thumbUrl: `https://rutube.ru/api/video/${id}/thumbnail/?redirect=1`,
    };
  }

  const vk = u.match(VK_RE);
  if (vk) {
    const id = (vk[1] || vk[2] || '').trim();
    if (id) {
      const [oid, vid] = id.split('_');
      return {
        provider: 'vk',
        id,
        url: `https://vkvideo.ru/video${id}`,
        embedUrl: `https://vk.com/video_ext.php?oid=${oid}&id=${vid}&hd=2&autoplay=1`,
        thumbUrl: null, // will be fetched via oembed
      };
    }
  }

  const vkExt = u.match(VK_EXT_RE);
  if (vkExt) {
    const params = new URLSearchParams(vkExt[1]);
    const oid = params.get('oid') ?? '';
    const vid = params.get('id') ?? '';
    if (oid && vid) {
      const id = `${oid}_${vid}`;
      const hash = params.get('hash');
      const hashPart = hash ? `&hash=${encodeURIComponent(hash)}` : '';
      return {
        provider: 'vk',
        id,
        url: `https://vkvideo.ru/video${id}`,
        embedUrl: `https://vk.com/video_ext.php?oid=${encodeURIComponent(oid)}&id=${encodeURIComponent(vid)}&hd=2&autoplay=1${hashPart}`,
        thumbUrl: null,
      };
    }
  }

  return null;
}

export function extractVideoLinks(text: string): VideoLink[] {
  if (!text) return [];
  // Match URLs (http/https) and also bare domains
  const urlRe = /(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/[^\s<>"']+|youtu\.be\/[^\s<>"']+|rutube\.ru\/[^\s<>"']+|vkvideo\.ru\/[^\s<>"']+|vk\.com\/(?:video[^\s<>"']+|clip[^\s<>"']+|video_ext\.php\?[^\s<>"']+))/gi;
  const matches = text.match(urlRe) ?? [];
  const seen = new Set<string>();
  const out: VideoLink[] = [];
  for (const m of matches) {
    const parsed = parseVideoUrl(m);
    if (!parsed) continue;
    const key = `${parsed.provider}:${parsed.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(parsed);
  }
  return out;
}

export function providerLabel(provider: VideoProvider): string {
  switch (provider) {
    case 'youtube': return 'YouTube';
    case 'rutube': return 'Rutube';
    case 'vk': return 'VK Видео';
  }
}

export function providerColor(provider: VideoProvider): string {
  switch (provider) {
    case 'youtube': return '#ff3b4a';
    case 'rutube': return '#65d46e';
    case 'vk': return '#4a8dff';
  }
}
