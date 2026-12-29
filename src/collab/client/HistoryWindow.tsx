'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, GitCompareArrows, History, LoaderCircle, RotateCcw, X } from 'lucide-react';
import type { MindMapDoc } from '@/legacy/types/mindmap';
import { buildExportSvg } from '@/legacy/utils/mindStorage';
import { compareMaps } from '../compare';
import { openDoc } from '../crypto/envelope';
import type { ProjectSummary, Version } from '../protocol';
import { api, sendJson } from './api';
import { confirmAction } from './Confirm';
import { keysForMap } from './keyring';
import { rawApi } from './raw-api';

interface Entry { key: string; kind: 'versions' | 'backups'; id: string; revision: number; who: string; label: string; at: string }
const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Миниатюра рисуется на устройстве из расшифрованной версии. Картинки вложений в ней не нужны. */
function Preview({ doc, label }: { doc: MindMapDoc; label: string }) {
  const src = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildExportSvg({ ...doc, appearance: { ...doc.appearance, thumbnails: false } }, 'midnight').svg)}`, [doc]);
  // 8.2.4: эскиз занимает всю отведённую область (растягивается вниз), а не фиксированные 208 px.
  return <div className="relative min-h-[260px] flex-1"><img data-testid="history-preview" src={src} alt={label} className="absolute inset-0 h-full w-full rounded-xl border border-indigo-400/20 bg-[#0b1420] object-contain" /></div>;
}

/** История карты: версии и снимки, просмотр, возврат и сравнение. Содержимое старых версий видит только владелец карты. */
export function HistoryWindow({ project, onClose }: { project: ProjectSummary; onClose: () => void }) {
  const [list, setList] = useState<Entry[] | null>(null);
  const [docs, setDocs] = useState<Record<string, MindMapDoc>>({});
  const [picked, setPicked] = useState<string[]>([]);
  const [current, setCurrent] = useState(project.revision);
  const [compare, setCompare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const owner = project.role === 'owner', id = project.id;

  const run = useCallback(async (work: () => Promise<void>) => { setBusy(true); setError(''); try { await work(); } catch (e) { setError(e instanceof Error ? e.message : 'Не получилось. Попробуйте ещё раз.'); } finally { setBusy(false); } }, []);
  const load = useCallback(async () => {
    const [h, b, p] = await Promise.all([api<{ versions: Version[] }>(`projects/${id}/history`), api<{ backups: { id: string; revision: number; kind: string; createdAt: string }[] }>(`projects/${id}/backups`), api<{ revision: number }>(`projects/${id}`)]);
    setCurrent(p.revision);
    const all: Entry[] = [...h.versions.map((v): Entry => ({ key: `v${v.revision}`, kind: 'versions', id: String(v.revision), revision: v.revision, who: v.authorName, label: v.label, at: v.createdAt })), ...b.backups.map((x): Entry => ({ key: `b${x.id}`, kind: 'backups', id: x.id, revision: x.revision, who: x.kind === 'auto' ? 'автоматически' : 'вручную', label: 'Снимок', at: x.createdAt }))].sort((a, z) => z.at.localeCompare(a.at));
    setList(all);
    setPicked((v) => (v.length ? v : all.slice(0, 1).map((e) => e.key)));
  }, [id]);
  useEffect(() => { void run(load); }, [load, run]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (document.querySelector('[role="alertdialog"]')) return; if (e.key === 'Escape') onClose(); e.stopImmediatePropagation(); }; window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true); }, [onClose]);
  // Содержимое загружаем только для выбранных записей.
  const need = picked.filter((k) => !docs[k]).join();
  useEffect(() => {
    if (!owner || !need || !list) return;
    let on = true;
    void run(async () => {
      for (const key of need.split(',')) {
        const e = list.find((x) => x.key === key); if (!e) continue;
        const { archived } = await rawApi<{ archived: MindMapDoc }>(`projects/${id}/archive/${e.kind}/${e.id}`);
        const doc = openDoc({ ...archived, id }, await keysForMap(id, project.keyVersion || 1).catch(() => []));
        if (on) setDocs((d) => ({ ...d, [key]: doc }));
      }
    });
    return () => { on = false; };
  }, [need, owner, list, id, project.keyVersion, run]);

  const pick = (key: string) => setPicked((v) => (compare ? (v.includes(key) ? v.filter((k) => k !== key) : [...v, key].slice(-2)) : [key]));
  const chosen = picked.map((k) => list?.find((e) => e.key === k)).filter((e): e is Entry => Boolean(e)).sort((a, z) => a.at.localeCompare(z.at));
  const diff = compare && chosen.length === 2 && docs[chosen[0].key] && docs[chosen[1].key] ? compareMaps(docs[chosen[0].key], docs[chosen[1].key]) : null;
  const restore = (e: Entry) => run(async () => {
    if (!(await confirmAction({ title: 'Вернуть эту версию?', text: `Карта станет такой, какой была ${when(e.at)}. Нынешнее состояние останется в истории.`, confirmText: 'Вернуть' }))) return;
    const saved = e.kind === 'versions' ? await api<{ revision: number }>(`projects/${id}/restore`, sendJson('POST', { revision: e.revision, current })) : await api<{ revision: number }>(`projects/${id}/backups/${e.id}/restore`, { method: 'POST' });
    window.dispatchEvent(new CustomEvent('tentacles:shared-revision', { detail: { projectId: id, revision: saved.revision } }));
    setPicked([]); await load();
  });
  const name = (e: Entry) => (e.kind === 'versions' ? `№${e.revision}` : `Снимок №${e.revision}`);

  return createPortal(<div className="fixed inset-0 z-[74] flex items-center justify-center bg-black/60 p-2 backdrop-blur-[3px] sm:p-5" onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-label="История версий" data-testid="history-window" className="flex h-[92vh] w-full max-w-[1400px] flex-col overflow-hidden rounded-2xl border border-indigo-400/40 bg-[#0e182c] text-slate-100 shadow-2xl">
      <header className="flex flex-wrap items-center gap-2 border-b border-indigo-400/20 px-4 py-3"><History size={17} className="text-cyan-300" /><div className="min-w-0 flex-1"><b className="text-[14px]">История версий</b><p className="truncate text-[11.5px] text-slate-400">{project.title}</p></div>
        {busy && <LoaderCircle size={15} className="animate-spin text-cyan-300" />}
        {project.role !== 'viewer' && <button type="button" disabled={busy} onClick={() => { void run(async () => { await api(`projects/${id}/backups`, { method: 'POST' }); await load(); }); }} className="flex items-center gap-1.5 rounded-lg bg-indigo-400/20 px-3 py-2 text-[12px] font-semibold hover:bg-indigo-400/30"><Camera size={13} />Сделать снимок</button>}
        {owner && <button type="button" aria-pressed={compare} onClick={() => { setCompare((v) => !v); setPicked((v) => v.slice(0, 1)); }} className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-semibold ${compare ? 'bg-cyan-300 text-slate-950' : 'bg-indigo-400/20 hover:bg-indigo-400/30'}`}><GitCompareArrows size={13} />Сравнить две</button>}
        <button type="button" aria-label="Закрыть историю" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-white/10"><X size={17} /></button></header>
      {error && <p role="alert" className="mx-4 mt-3 rounded-lg bg-rose-500/15 px-3 py-2 text-[12px] text-rose-200">{error}</p>}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <ul className="thin-scroll min-h-0 flex-1 space-y-0.5 overflow-y-auto border-indigo-400/20 p-2 md:max-w-[330px] md:border-r">{list?.map((e) => { const now = e.kind === 'versions' && e.revision === current; return <li key={e.key}><button type="button" data-testid="history-item" data-key={e.key} aria-pressed={picked.includes(e.key)} disabled={!owner} onClick={() => pick(e.key)} className={`w-full rounded-xl px-3 py-2 text-left ${picked.includes(e.key) && owner ? 'bg-indigo-400/25' : 'enabled:hover:bg-white/5'}`}>
          <span className="flex gap-2 text-[12.5px]"><b>{name(e)}</b><span className="flex-1 truncate text-slate-300">{e.label === 'Изменена карта' ? '' : e.kind === 'versions' ? e.label : ''}</span>{now && <span className="text-[11px] text-emerald-300">сейчас</span>}</span><span className="block text-[11px] text-slate-400">{when(e.at)} · {e.who}</span></button></li>; })}
          {list && !list.length && <li className="p-3 text-[12px] text-slate-400">История пока пуста.</li>}</ul>
        <div className="thin-scroll flex min-h-0 flex-[2] flex-col gap-3 overflow-y-auto border-t border-indigo-400/20 p-4 md:border-t-0">
          {!owner ? <p className="text-[12.5px] text-slate-300">Смотреть, сравнивать и возвращать прежние версии может владелец карты.</p>
            : compare && chosen.length < 2 ? <p className="text-[12.5px] text-slate-300">Выберите в списке две записи.</p>
              : <><div className={compare ? 'grid gap-3 sm:grid-cols-2' : 'flex min-h-0 flex-1 flex-col'}>{chosen.map((e) => <section key={e.key} className="flex min-h-0 flex-1 flex-col gap-2"><h3 className="text-[12.5px] font-bold">{name(e)}, {when(e.at)}</h3>{docs[e.key] ? <><Preview doc={docs[e.key]} label={`Миниатюра: ${name(e)}`} /><p className="text-[11.5px] text-slate-400">«{docs[e.key].title}», узлов: {Object.keys(docs[e.key].nodes).length}</p>
                {!(e.kind === 'versions' && e.revision === current) && <button type="button" disabled={busy} onClick={() => { void restore(e); }} className="flex items-center gap-1.5 rounded-lg bg-indigo-400 px-3 py-2 text-[12px] font-bold text-slate-950 hover:bg-indigo-300 disabled:opacity-50"><RotateCcw size={13} />Вернуть</button>}</> : <div className="grid h-52 place-items-center rounded-xl border border-indigo-400/20 text-[12px] text-slate-400">{error ? 'Не открылась' : 'Открываем…'}</div>}</section>)}</div>
                {diff && <section data-testid="history-diff" className="space-y-1.5"><h3 className="text-[13px] font-bold">Что изменилось: {diff.length || 'ничего'}</h3><ul className="space-y-1 text-[12.5px]">{diff.slice(0, 200).map((d, i) => <li key={i} className="flex gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5"><span className={`w-[74px] shrink-0 font-semibold ${d.kind === 'added' ? 'text-emerald-300' : d.kind === 'removed' ? 'text-rose-300' : 'text-amber-200'}`}>{d.kind === 'added' ? 'добавлено' : d.kind === 'removed' ? 'удалено' : 'изменено'}</span><span className="min-w-0 break-words">{d.text}{d.details && <span className="block text-[11.5px] text-slate-400">{d.details}</span>}</span></li>)}</ul></section>}</>}
        </div>
      </div>
    </div>
  </div>, document.body);
}
