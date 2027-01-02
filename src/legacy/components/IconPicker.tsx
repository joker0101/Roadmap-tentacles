import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Brain, LoaderCircle, Paintbrush, Search, X } from 'lucide-react';
import { ThemeDef } from '../types/mindmap';
import { aiScope, isStopped, suggestIcon, suggestSvgIcon, useAiStatus, useConsent } from '@/collab/client/ai';
import { AiState, ConsentSwitch } from './AiParts';
import { EMOJI_LIST, ICON_CATALOG, ICON_CATEGORIES, TaskIcon } from './TaskIcon';
import { SvgIconImage } from './CustomSvgIcon';

/** 8.2.6 §2 (пакет): цель выбора иконки — узел. Несколько целей = выделение: одна правка на все узлы. */
export interface IconTarget { id: string; text: string }
/** customSvg (8.2.7 §3): очищенная SVG-иконка из ИИ; тогда icon не задаётся. */
export type IconPick = { id: string; icon: string | undefined; customSvg?: string };

/** Черновик SVG-иконки до применения: превью показывается, пока пользователь не выбрал. */
type SvgDraft = { id: string; text: string; svg?: string; libIcon?: string; dropped: string[] };
/** 8.2.7: число попыток рисунка на узел до подстановки из библиотеки. */
const SVG_ATTEMPTS = 3;

/** Подбор по тексту узла. До нажатия кнопки запросов нет: галерея работает без сети.
 *  Несколько целей: иконка подбирается по очереди для каждого узла; результат применяется одной правкой. */
function IconSuggest({ text, targets, svgTargets, theme, onSelect, onSelectMany }: { text: string; targets?: IconTarget[]; svgTargets?: IconTarget[]; theme: ThemeDef; onSelect: (icon: string | undefined) => void; onSelectMany?: (picks: IconPick[]) => void }) {
  const scope = aiScope(), consent = useConsent(scope);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const { status, check } = useAiStatus(open);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const many = !!targets && targets.length > 1 && !!onSelectMany;
  const [svgBusy, setSvgBusy] = useState(false);
  const [svgDrafts, setSvgDrafts] = useState<SvgDraft[] | null>(null);
  /** 8.2.7 §3: отдельная кнопка. Для каждого узла ИИ рисует SVG; результат — только превью, без записи в карту. */
  /** 8.2.7: одна попытка SVG с повторами. Битый или пустой ответ не показывается — просто повтор. */
  const drawOne = async (text: string, signal: AbortSignal): Promise<{ svg: string; dropped: string[] } | null> => {
    for (let attempt = 0; attempt < SVG_ATTEMPTS; attempt += 1) {
      if (signal.aborted) return null;
      try { return await suggestSvgIcon(text, scope, signal); } catch (e) { if (isStopped(e)) return null; }
    }
    return null;
  };
  /** 8.2.7: иконка из библиотеки, если ИИ так и не нарисовал за все повторы. Пользователь ошибок не видит. */
  const libraryFallback = (text: string) => suggestIcon(text, EMOJI_LIST, scope).catch(() => undefined);
  const runSvg = () => {
    setOpen(true);
    if (!consent || busy || svgBusy || !svgTargets?.length) return;
    const ctl = new AbortController(); stop.current = ctl; setSvgBusy(true); setError(''); setSvgDrafts(null);
    void (async () => {
      const drafts: SvgDraft[] = [];
      for (const t of svgTargets) {
        if (ctl.signal.aborted) break;
        const r = await drawOne(t.text, ctl.signal);
        if (ctl.signal.aborted) break;
        if (r) drafts.push({ id: t.id, text: t.text, svg: r.svg, dropped: r.dropped });
        else drafts.push({ id: t.id, text: t.text, dropped: [], libIcon: await libraryFallback(t.text) });
      }
      if (!ctl.signal.aborted) setSvgDrafts(drafts);
    })().finally(() => setSvgBusy(false));
  };
  /** 8.2.7: «Другую» — перегенерация одного узла в черновике, остальные не трогаем. */
  const redraw = (id: string) => {
    const t = svgTargets?.find((x) => x.id === id); if (!t || svgBusy) return;
    const ctl = new AbortController(); stop.current = ctl; setSvgBusy(true);
    void (async () => {
      const r = await drawOne(t.text, ctl.signal);
      if (ctl.signal.aborted) return;
      const next: SvgDraft = r ? { id, text: t.text, svg: r.svg, dropped: r.dropped } : { id, text: t.text, dropped: [], libIcon: await libraryFallback(t.text) };
      setSvgDrafts((cur) => (cur ?? []).map((d) => (d.id === id ? next : d)));
    })().finally(() => setSvgBusy(false));
  };
  const applySvg = () => {
    const list = svgDrafts ?? [];
    if (!list.length) return;
    // Одна правка на все узлы: onSelectMany → patchIcons, один Ctrl+Z.
    const picks = list.map((d) => ({ id: d.id, icon: d.svg ? undefined : d.libIcon, customSvg: d.svg }));
    if (onSelectMany) onSelectMany(picks);
    else onSelect(picks[0].icon);
    setSvgDrafts(null);
  };
  const run = () => {
    setOpen(true);
    if (!consent || busy) return;
    const ctl = new AbortController(); stop.current = ctl; setBusy(true); setError('');
    if (many) {
      const list = targets!;
      setProgress({ done: 0, total: list.length });
      void (async () => {
        const picks: IconPick[] = [];
        let failed = 0; let lastError = '';
        for (let i = 0; i < list.length; i += 1) {
          if (ctl.signal.aborted) break;
          try {
            const icon = await suggestIcon(list[i].text, EMOJI_LIST, scope, ctl.signal);
            picks.push({ id: list[i].id, icon });
          } catch (e) {
            if (isStopped(e)) break;
            failed += 1; lastError = (e as Error).message;
          }
          setProgress({ done: i + 1, total: list.length });
        }
        if (picks.length) onSelectMany!(picks);
        if (failed) { setError(`Не подобрано для ${failed} из ${list.length}: ${lastError}`); void check(); }
      })().finally(() => { setBusy(false); setProgress(null); });
      return;
    }
    void suggestIcon(text, EMOJI_LIST, scope, ctl.signal).then(onSelect, (e: Error) => { if (!isStopped(e)) { setError(e.message); void check(); } }).finally(() => setBusy(false));
  };
  return <div className="mb-2 space-y-2">
    <button type="button" data-testid="icon-ai" onClick={run} disabled={busy} className="flex w-full items-center gap-2 rounded-lg border border-indigo-400/50 bg-indigo-400/10 px-2.5 py-2 text-left text-[11px] font-medium hover:bg-indigo-400/20 disabled:opacity-60" style={{ color: theme.text }}>{busy ? <LoaderCircle size={14} className="animate-spin" /> : <Brain size={14} />}{busy ? (progress ? `ИИ выбирает… ${progress.done} из ${progress.total}` : 'ИИ выбирает…') : (many ? `Подобрать с ИИ для ${targets!.length} узлов` : 'Подобрать с ИИ по тексту узла')}</button>
    {svgTargets?.length ? <button type="button" data-testid="icon-svg-ai" onClick={runSvg} disabled={busy || svgBusy} className="flex w-full items-center gap-2 rounded-lg border border-indigo-400/50 bg-indigo-400/10 px-2.5 py-2 text-left text-[11px] font-medium hover:bg-indigo-400/20 disabled:opacity-60" style={{ color: theme.text }}>{svgBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Paintbrush size={14} />}<span>{svgBusy ? 'Рисую иконку…' : 'Сгенерировать иконку с ИИ'}</span></button> : null}
    {svgDrafts && <div data-testid="icon-svg-preview" className="thin-scroll max-h-[260px] space-y-2 overflow-y-auto rounded-xl border p-2" style={{ borderColor: theme.border }}>
      {svgDrafts.map((d) => <div key={d.id} data-testid="icon-svg-item" className="flex items-center gap-2">
        {d.svg ? <SvgIconImage svg={d.svg} size={40} /> : d.libIcon ? <TaskIcon value={d.libIcon} size={40} /> : <span className="h-10 w-10 shrink-0 rounded-md border border-dashed" style={{ borderColor: theme.border }} />}
        <div className="min-w-0 flex-1 text-[11px]">
          <div className="truncate" title={d.text}>{d.text || 'Узел'}</div>
          {d.svg
            ? d.dropped.length > 0 && <div className="text-[10px] text-amber-400">Убрано небезопасное: {d.dropped.join(', ')}</div>
            : d.libIcon ? <div className="text-[10px]" style={{ color: theme.textMuted }}>Из библиотеки</div> : null}
          {svgTargets && svgTargets.length > 0 && <button type="button" data-testid="icon-svg-redraw" onClick={() => redraw(d.id)} disabled={svgBusy} className="mt-0.5 rounded-md border px-2 py-0.5 text-[10px] disabled:opacity-60" style={{ borderColor: theme.border, color: theme.accent }}>Другую</button>}
        </div>
      </div>)}
      {svgDrafts.length > 0
        ? <div className="flex gap-2">
            <button type="button" data-testid="icon-svg-apply" onClick={applySvg} disabled={svgBusy} className="flex-1 rounded-lg border border-emerald-400/60 bg-emerald-400/15 py-1.5 text-[11px] font-medium disabled:opacity-60" style={{ color: theme.text }}>{svgDrafts.length > 1 ? `Применить к ${svgDrafts.length} узлам` : 'Применить'}</button>
            <button type="button" data-testid="icon-svg-cancel" onClick={() => setSvgDrafts(null)} className="rounded-lg border px-3 py-1.5 text-[11px]" style={{ borderColor: theme.border, color: theme.textMuted }}>Отмена</button>
          </div>
        : null}
    </div>}
    {open && !consent && <div className="rounded-xl bg-[#101a30]"><ConsentSwitch scope={scope} /></div>}
    {open && status && !status.ready && <div className="rounded-xl bg-[#101a30]"><AiState status={status} onCheck={() => { void check(); }} /></div>}
    {error && status?.ready && <p role="alert" className="text-[11px] text-rose-400">{error}</p>}
  </div>;
}

/** Галерея отдельным окном: из меню узла и из карточки. */
export function IconDialog({ onClose, ...props }: Parameters<typeof IconPicker>[0] & { onClose: () => void }) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); e.stopImmediatePropagation(); }; window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true); }, []);
  return createPortal(<div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]" onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-label="Иконка узла" data-testid="icon-dialog" className="relative rounded-2xl border p-3" style={{ background: props.theme.surface, borderColor: props.theme.borderStrong, boxShadow: props.theme.shadow }}>
      <button type="button" aria-label="Закрыть галерею" onClick={onClose} className="absolute -right-2 -top-2 rounded-full border p-1" style={{ background: props.theme.surface, borderColor: props.theme.border, color: props.theme.text }}><X size={13} /></button>
      <IconPicker {...props} />
    </div>
  </div>, document.body);
}

export function IconPicker({ value, nodeText, nodeId, hasSvg, targets, onSelectMany, theme, onSelect, onDrawCustom }: { value?: string; /** Текст узла для подбора с ИИ. */ nodeText?: string; /** 8.2.7 §3: узел (или выделение), которому применяется SVG из ИИ. */ nodeId?: string; /** У узла уже есть SVG-иконка: показываем «Убрать иконку». */ hasSvg?: boolean; /** 8.2.6: выделенные узлы — иконка и подбор ИИ для каждого. */ targets?: IconTarget[]; onSelectMany?: (picks: IconPick[]) => void; theme: ThemeDef; onSelect: (icon: string | undefined) => void; onDrawCustom: () => void }) {
  const bulk = !!targets && targets.length > 1 && !!onSelectMany;
  const svgTargets: IconTarget[] | undefined = bulk ? targets : nodeId ? [{ id: nodeId, text: nodeText ?? '' }] : undefined;
  const pickAll = (icon: string | undefined) => (bulk ? onSelectMany!(targets!.map((t) => ({ id: t.id, icon }))) : onSelect(icon));
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Все');
  const filtered = ICON_CATALOG.filter((i) => (category === 'Все' || i.category === category || i.topics?.includes(category)) && (!query.trim() || `${i.label} ${i.id} ${i.category} ${i.topics?.join(' ') ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())));
  return (
    <div className="w-[296px] max-h-[min(640px,calc(100vh-48px))] overflow-y-auto pr-1" style={{ color: theme.text }}>
      <div className="flex items-center justify-between px-1 pb-2 text-xs font-semibold">
        <span>{bulk ? `Иконки для ${targets!.length} узлов` : 'Иконки для задач'}</span><span className="font-mono text-[10px] font-normal" style={{ color: theme.textMuted }}>{ICON_CATALOG.length}</span>
      </div>
      <button type="button" aria-label="Нарисовать свою иконку…" onClick={onDrawCustom} className="mb-2 flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] font-medium transition-colors hover:bg-sky-500/10" style={{ borderColor: theme.accent, color: theme.accent }}><Paintbrush size={14} /><span>Нарисовать свою иконку…</span><span className="ml-auto font-mono text-[9px] opacity-60">SVG</span></button>
      {(nodeText || bulk) && <IconSuggest text={nodeText ?? ''} targets={targets} svgTargets={svgTargets} theme={theme} onSelect={onSelect} onSelectMany={onSelectMany} />}
      <label className="mb-2 flex items-center gap-2 rounded-lg border px-2.5 py-2" style={{ borderColor: theme.border }}>
        <Search size={13} style={{ color: theme.textMuted }} />
        <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Реактор, UV, космос…" className="w-full bg-transparent text-xs outline-none" />
        {query && <button title="Очистить поиск иконок" onClick={() => setQuery('')}><X size={12} /></button>}
      </label>
      <div className="thin-scroll mb-2 flex max-h-28 flex-wrap gap-1 overflow-y-auto">
        {ICON_CATEGORIES.map((c) => <button key={c} onClick={() => setCategory(c)} className="rounded-md px-2 py-1 text-[10px] transition-colors" style={{ color: category === c ? theme.accent : theme.textMuted, background: category === c ? `${theme.accent}1d` : 'transparent' }}>{c}</button>)}
      </div>
      <div className="thin-scroll grid max-h-[230px] grid-cols-8 gap-1 overflow-y-auto py-1" role="list" aria-label="Каталог иконок">
        {filtered.map((i) => <button key={i.id} onClick={() => pickAll(i.id === value ? undefined : i.id)} title={i.label} aria-label={i.label} className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-sky-500/15" style={{ background: value === i.id ? `${theme.accent}22` : undefined, color: theme.text }}><TaskIcon value={i.id} size={18} /></button>)}
      </div>
      {filtered.length === 0 && <p className="py-6 text-center text-xs" style={{ color: theme.textMuted }}>Иконок не найдено</p>}
      {(value || hasSvg) && <button onClick={() => pickAll(undefined)} className="mt-2 w-full rounded-lg border-t py-2 text-[11px] text-rose-400 hover:bg-rose-500/10" style={{ borderColor: theme.border }}>Убрать иконку</button>}
    </div>
  );
}