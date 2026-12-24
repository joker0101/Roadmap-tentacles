'use client';

import { useEffect, useState } from 'react';
import type { MindMapDoc, NodeAttachment } from '@/legacy/types/mindmap';
import { cryptoReady, isSealed, openDoc } from '../crypto/envelope';
import { attachmentBytes, fileId, isServerFile, useAttachmentUrl } from './files';
import { keyFromHash } from './keyring';
import { rawApi } from './raw-api';

interface Snapshot { title: string; description: string; publishedAt: string; revision: number; document: MindMapDoc }

function File({ item, token }: { item: NodeAttachment; token: string }) {
  const id = fileId(item);
  const here = isServerFile(item) && id ? { ...item, dataUrl: `/api/board/published/${token}/files/${id}` } : item;
  const url = useAttachmentUrl(here);
  const save = async () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([await attachmentBytes(here)])); link.download = item.name; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  };
  return <button type="button" onClick={() => { void save().catch(() => {}); }} title={`Скачать ${item.name}`} className="flex max-w-[180px] flex-col overflow-hidden rounded-lg border border-white/10 text-left text-[11px] hover:border-violet-300/60">
    {item.kind === 'image' && url && <img src={url} alt={item.name} className="max-h-40 w-full object-cover" />}<span className="truncate px-2 py-1">{item.name}</span></button>;
}
function Branch({ doc, id, depth, token }: { doc: MindMapDoc; id: string; depth: number; token: string }) {
  const node = doc.nodes[id];
  if (!node || depth > 55) return null;
  return <li className="my-1.5">
    <div className="text-sm leading-relaxed">{node.text || 'Без названия'}{node.meta && <span className="ml-2 font-mono text-[11px] text-slate-500">{node.meta}</span>}</div>
    {node.note && <p className="whitespace-pre-wrap text-[12.5px] text-slate-400">{node.note}</p>}
    {node.tasks?.map((t) => <div key={t.id} className={`text-[12.5px] ${t.done ? 'text-slate-500 line-through' : 'text-slate-300'}`}>{t.done ? '☑' : '☐'} {t.text}</div>)}
    {node.attachments && node.attachments.length > 0 && <div className="mt-1 flex flex-wrap gap-2">{node.attachments.map((a) => <File key={a.id} item={a} token={token} />)}</div>}
    {node.children.length > 0 && <ul className="ml-3 border-l border-white/10 pl-3">{node.children.map((child) => <Branch key={child} doc={doc} id={child} depth={depth + 1} token={token} />)}</ul>}
  </li>;
}

/** Опубликованная карта. Ключ находится в адресе после # и на сервер не уходит. */
export function PublishedView({ token }: { token: string }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    void (async () => {
      const snapshot = await rawApi<Snapshot>(`published/${encodeURIComponent(token)}`);
      if (!isSealed(snapshot.document.title)) return setData(snapshot);
      await cryptoReady();
      const key = await keyFromHash(new URLSearchParams(window.location.hash.slice(1)).get('key'));
      if (!key) throw new Error('В ссылке нет ключа. Попросите владельца прислать её целиком, вместе с частью после знака #.');
      try { const document = openDoc(snapshot.document, [key]); setData({ ...snapshot, title: document.title, document }); }
      catch { throw new Error('Ключ в ссылке не подходит к этой карте. Проверьте, что ссылка скопирована целиком.'); }
    })().catch((e) => setError(e instanceof Error ? e.message : 'Не удалось открыть карту.'));
  }, [token]);
  return <main className="h-screen overflow-y-auto bg-[#0b1420] px-4 py-8 text-slate-100"><div className="mx-auto max-w-3xl">
    <div className="mb-1 text-[11px] text-violet-300">ТЕНТАКЛИ · опубликованная карта · только чтение</div>
    {error ? <p role="alert" className="mt-4 rounded-xl bg-rose-500/15 p-4 text-sm text-rose-200">{error}</p> : !data ? <p className="mt-4 text-sm text-slate-400">Открываем карту…</p> : <>
      <h1 className="text-2xl font-bold">{data.title}</h1>
      <p className="mt-1 text-xs text-slate-400">Снимок от {new Date(data.publishedAt).toLocaleString('ru-RU')} · версия №{data.revision}</p>
      <ul className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-4">{[data.document.rootId, ...(data.document.centers ?? []).filter((c) => c !== data.document.rootId)].map((id) => <Branch key={id} doc={data.document} id={id} depth={0} token={token} />)}</ul>
    </>}
  </div></main>;
}
