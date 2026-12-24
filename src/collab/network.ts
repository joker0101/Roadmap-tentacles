/** Canonicalize and validate a public web origin before constructing invite links. */
export function publicOrigin(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    if (['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost')) return null;
    if (url.hostname.startsWith('172.') || url.hostname.startsWith('10.') || /^192\.168\./.test(url.hostname)) return null;
    return url.origin;
  } catch { return null; }
}
export function inviteUrl(base: string | null, token: string): string | null {
  const origin = publicOrigin(base);
  return origin ? `${origin}/#invite=${encodeURIComponent(token)}` : null;
}
