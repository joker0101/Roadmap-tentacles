'use client';

import { useCallback, useEffect, useState } from 'react';
import { commentContext, cryptoReady, isSealed, openString, sealString } from '../crypto/envelope';
import type { NodeComment } from '../protocol';
import { mentionedIds } from '../mentions';
import { api, mapKeyVersion, sendJson } from './api';
import { keysForMap, latestKey } from './keyring';

export type OpenComment = NodeComment & { unreadable?: boolean };

/** Комментарии узла. Текст шифруется ключом карты, автор и время открыты. */
export function useComments(projectId: string | null, nodeId: string) {
  const [items, setItems] = useState<OpenComment[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!projectId) return [];
    const { comments } = await api<{ comments: NodeComment[] }>(`projects/${projectId}/comments?node=${encodeURIComponent(nodeId)}`);
    if (!comments.some((c) => isSealed(c.text))) return comments;
    await cryptoReady();
    const keys = await keysForMap(projectId, mapKeyVersion(projectId) || (await latestKey(projectId))?.version || 1);
    return comments.map((c): OpenComment => {
      if (!isSealed(c.text)) return c;
      try { return { ...c, text: openString(keys, c.text, commentContext(projectId, nodeId)) }; } catch { return { ...c, text: '', unreadable: true }; }
    });
  }, [projectId, nodeId]);
  useEffect(() => {
    let alive = true;
    setItems([]); setError('');
    const refresh = () => { void load().then((list) => { if (alive) { setItems(list); setError(''); } }, (e: Error) => { if (alive) setError(e.message); }); };
    const onChange = (e: Event) => { if ((e as CustomEvent<{ nodeId: string }>).detail?.nodeId === nodeId) refresh(); };
    refresh();
    window.addEventListener('tentacles:comments', onChange);
    window.addEventListener('tentacles:keys-unlocked', refresh);
    const poll = setInterval(() => { if (!document.hidden) refresh(); }, 30_000); // если WebSocket недоступен
    return () => { alive = false; clearInterval(poll); window.removeEventListener('tentacles:comments', onChange); window.removeEventListener('tentacles:keys-unlocked', refresh); };
  }, [load, nodeId]);

  const add = async (text: string, parentId: string | null, people: { id: string; name: string }[]) => {
    if (!projectId) return;
    let body = text;
    if (mapKeyVersion(projectId) > 0) {
      const keys = await keysForMap(projectId, mapKeyVersion(projectId));
      body = sealString(keys[0], text, commentContext(projectId, nodeId));
    }
    await api(`projects/${projectId}/comments`, sendJson('POST', { nodeId, text: body, parentId, mentions: mentionedIds(text, people) }));
    setItems(await load());
  };
  const remove = async (id: string) => { await api(`projects/${projectId}/comments/${id}`, { method: 'DELETE' }); setItems(await load()); };
  return { items, error, add, remove };
}
