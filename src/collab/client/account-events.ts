'use client';

import { useEffect } from 'react';

/**
 * Соединение аккаунта: сервер сообщает, что на другом устройстве создали, переименовали или удалили карту,
 * а владельцу — о новом запросе на восстановление. В событии нет текста: список перечитывается обычным запросом.
 * Без WebSocket программа сама проверяет список раз в 10 секунд.
 */
export function useAccountEvents(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let alive = true, delay = 1000, ws: WebSocket | null = null, retry: ReturnType<typeof setTimeout> | undefined;
    const tell = (kind: string) => window.dispatchEvent(new CustomEvent('tentacles:account-event', { detail: { kind } }));
    const connect = () => {
      if (!alive) return;
      const url = new URL('/realtime/user', window.location.origin);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(url);
      // Пока связи не было, события могли пройти мимо.
      ws.onopen = () => { delay = 1000; tell('refresh'); };
      ws.onmessage = (e) => { try { const m = JSON.parse(String(e.data)) as { type: string; kind: string }; if (m.type === 'user') tell(m.kind); } catch { /* чужой формат */ } };
      ws.onerror = () => ws?.close();
      ws.onclose = () => { if (alive) { retry = setTimeout(connect, delay); delay = Math.min(delay * 2, 30_000); } };
    };
    connect();
    const poll = setInterval(() => { if (!document.hidden && ws?.readyState !== WebSocket.OPEN) tell('refresh'); }, 10_000);
    return () => { alive = false; clearTimeout(retry); clearInterval(poll); ws?.close(); };
  }, [enabled]);
}
