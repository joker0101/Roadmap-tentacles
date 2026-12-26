import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Brain, LoaderCircle, X } from 'lucide-react';
import {
  BRAINSTORM_PROMPT, GDD_PROMPT, NAMES_PROMPT, PROJECT_PROMPT, PROTOCOL_PROMPT, nodeContext, treePrompt,
  parseGdd, parseIdeas, parseNames, parseProject, parseProtocol, parseTree,
  type AiPurpose, type Graph, type Item, type NodeCtxSource, type Protocol,
} from '@/collab/ai-text';
import { askAi, isStopped, setConsent, useAiStatus, useConsent, type AiScope } from '@/collab/client/ai';
import { today } from '@/collab/deadlines';
import type { MindNode } from '../types/mindmap';
import { AiState, ConsentSwitch } from './AiParts';

export type BuildKind = 'develop' | 'project' | 'gdd' | 'protocol' | 'brainstorm' | 'names';

/** Результат, который уходит в карту. Что делать с ним — решает владелец окна. */
export type BuildResult = { kind: BuildKind; graph?: Graph; name?: string; texts?: string[]; picked?: string; center?: boolean; asNodes?: boolean; placement?: Placement };
/** 8.08 (п.4): inside — корни графа подзадачами выбранного узла; beside — соседями узла под его родителем. */
export type Placement = 'inside' | 'beside';

type Parsed = { type: 'graph'; graph: Graph; name?: string } | { type: 'list'; items: string[] };

interface Cfg {
  title: string; hint: string; label: string; placeholder: string; cta: string; required: boolean;
  /** Что именно уходит в ИИ: подпись согласия (2.2 — расшифровка встречи и т.п.). */
  consent: string;
  purpose: AiPurpose; fn: string; system?: string;
  /** Системный промпт, зависящий от узла (дерево вшивает текст узла). */
  systemFor?: (node: MindNode | undefined, ctx: string, allowed: boolean) => string;
  build: (input: string, node?: MindNode) => string;
  parse: (raw: string, input: string) => Parsed | null;
}

const PLACEMENT_KEY = 'tentacles-ai-develop-placement';
function readPlacement(): Placement {
  try { return localStorage.getItem(PLACEMENT_KEY) === 'beside' ? 'beside' : 'inside'; } catch { return 'inside'; }
}

const ruDate = (day: string) => day.split('-').reverse().join('.');
/** Протокол: три ветки — участники, решения, задачи с ответственными и сроками. */
function protocolGraph(p: Protocol): Graph {
  let n = 0;
  const make = (text: string, extra: Partial<Item> = {}): Item => ({ id: `p${(n += 1)}`, text, days: null, tasks: [], children: [], ...extra });
  const roots = [
    make('Участники', { children: p.participants.map((x) => make(x)) }),
    make('Решения', { children: p.decisions.map((x) => make(x)) }),
    make('Задачи', { children: p.tasks.map((t) => make(t.text, { days: t.days, note: t.assignee ? `Ответственный: ${t.assignee}` : undefined })) }),
  ].filter((r) => r.children.length);
  return { roots, links: [] };
}

const CFG: Record<BuildKind, Cfg> = {
  develop: {
    title: 'Развить с ИИ', hint: 'Дерево подзадач на 2–3 уровня: ветки, задачи, сроки и связи между ними. Ничего не меняется до «Применить».',
    label: 'Направление (необязательно)', placeholder: 'Например: упор на бюджет и сроки', cta: 'Сгенерировать', required: false,
    consent: 'Разрешить ИИ читать содержимое этой карты',
    purpose: 'develop', fn: 'develop', systemFor: (node, ctx, allowed) => treePrompt(allowed ? (node?.text ?? '') : 'Узел карты', ctx),
    build: (input) => `Направление: ${input.trim() || 'не задано'}`,
    parse: (raw) => { const g = parseTree(raw); return g && { type: 'graph', graph: g }; },
  },
  project: {
    title: 'Создать проект с ИИ', hint: 'ИИ построит структуру карты: ветки, задачи, связи и сроки. Сначала покажем превью.',
    label: 'Опишите проект', placeholder: 'Например: разработка игры про космических пиратов', cta: 'Создать структуру', required: true,
    consent: 'Разрешить ИИ прочитать описание проекта',
    purpose: 'project', fn: 'project', system: PROJECT_PROMPT,
    build: (input) => `Описание проекта: ${input.trim()}`,
    parse: (raw) => { const g = parseProject(raw); return g && { type: 'graph', graph: g }; },
  },
  gdd: {
    title: 'Создать GDD', hint: 'Карта из 7 разделов: жанр, сеттинг, механики, персонажи, уровни, монетизация, технический стек.',
    label: 'Опишите идею игры: жанр, сеттинг, ключевые механики', placeholder: 'Например: RPG про космических пиратов, открытый мир, абордаж', cta: 'Создать GDD', required: true,
    consent: 'Разрешить ИИ прочитать описание игры',
    purpose: 'gdd', fn: 'gdd', system: GDD_PROMPT,
    build: (input) => `Идея игры: ${input.trim()}`,
    parse: (raw, input) => { const g = parseGdd(raw); return g && { type: 'graph', graph: g, name: `GDD: ${input.trim().slice(0, 40)}` }; },
  },
  protocol: {
    title: 'Протокол встречи', hint: 'Вставьте текст или расшифровку встречи. Получится карта с участниками, решениями и задачами.',
    label: 'Расшифровка встречи', placeholder: 'Вставьте расшифровку или заметки встречи…', cta: 'Создать протокол', required: true,
    consent: 'Разрешить ИИ прочитать расшифровку встречи',
    purpose: 'protocol', fn: 'protocol', system: PROTOCOL_PROMPT,
    build: (input) => `Текст встречи:\n${input.trim()}`,
    parse: (raw) => { const p = parseProtocol(raw); return p && { type: 'graph', graph: protocolGraph(p), name: `Протокол от ${ruDate(today())}` }; },
  },
  brainstorm: {
    title: 'Мозговой штурм', hint: 'ИИ предложит 10–15 идей. Отметьте лучшие — они станут подзадачами.',
    label: 'Тема', placeholder: '', cta: 'Придумать идеи', required: true,
    consent: 'Разрешить ИИ прочитать тему',
    purpose: 'brainstorm', fn: 'brainstorm', system: BRAINSTORM_PROMPT,
    build: (input) => `Тема: ${input.trim()}`,
    parse: (raw) => { const ideas = parseIdeas(raw); return ideas && { type: 'list', items: ideas }; },
  },
  names: {
    title: 'Подобрать название', hint: 'Выберите вариант — он сразу применится.',
    label: 'Название сейчас', placeholder: '', cta: 'Предложить названия', required: false,
    consent: 'Разрешить ИИ прочитать название карты',
    purpose: 'names', fn: 'names', system: NAMES_PROMPT,
    build: (input) => `Текущее название: ${input.trim() || 'без названия'}`,
    parse: (raw) => { const names = parseNames(raw); return names && { type: 'list', items: names }; },
  },
};

/** Удалённые узлы уходят вместе с поддеревом; связь остаётся только между оставшимися. */
function finalize(items: Item[], removed: Set<string>, edit: Record<string, string>): Item[] {
  return items.filter((i) => !removed.has(i.id)).map((i) => ({ ...i, text: (edit[i.id] ?? i.text).trim() || i.text, children: finalize(i.children, removed, edit) }));
}
function ids(items: Item[], out = new Set<string>()) { for (const i of items) { out.add(i.id); ids(i.children, out); } return out; }
function flat(items: Item[], out: Item[] = []) { for (const i of items) { out.push(i); flat(i.children, out); } return out; }

/**
 * Общее окно «ИИ предлагает — человек правит и подтверждает». Ничего не меняет в карте,
 * пока не нажата кнопка применения. Согласие — своё у каждой функции.
 */
export function AiBuild({ kind, node, map, initial = '', scope, auto = false, onApply, onClose }: {
  kind: BuildKind; node?: MindNode; map?: NodeCtxSource; initial?: string; scope: AiScope; auto?: boolean;
  onApply: (result: BuildResult) => void; onClose: () => void;
}) {
  const cfg = CFG[kind];
  const fnScope: AiScope = { ...scope, fn: cfg.fn };
  const { status, check } = useAiStatus();
  const consent = useConsent(fnScope);
  const [input, setInput] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [off, setOff] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<number>>(new Set());
  /** 2.3.3: идеи идут задачами узла (по умолчанию) или ветками-узлами. */
  const [asNodes, setAsNodes] = useState(false);
  /** 8.08 (п.4): куда класть результат «Развить с ИИ». По умолчанию — внутрь ветки; выбор запоминается. */
  const [placement, setPlacementState] = useState<Placement>(readPlacement);
  const setPlacement = (p: Placement) => { setPlacementState(p); try { localStorage.setItem(PLACEMENT_KEY, p); } catch { /* места нет: выбор на сессию */ } };
  const stop = useRef<AbortController | null>(null), closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); e.stopImmediatePropagation(); };
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('keydown', key, true); stop.current?.abort(); };
  }, []);

  const can = Boolean(status?.ready) && consent && !busy && (!cfg.required || input.trim().length > 0);
  const run = async () => {
    const ctl = new AbortController(); stop.current = ctl;
    setBusy(true); setError(''); setParsed(null); setRemoved(new Set()); setEdit({}); setOff(new Set()); setPicked(new Set());
    const ask = () => askAi({ scope: fnScope, signal: ctl.signal, purpose: cfg.purpose, content: true, system: cfg.systemFor ? cfg.systemFor(node, node && map ? nodeContext(map, node.id, consent) : '', consent) : (cfg.system ?? ''), prompt: cfg.build(input, node), json: true });
    try {
      const first = cfg.parse(await ask(), input) ?? cfg.parse(await ask(), input);
      if (!first) throw new Error('ИИ ответил не по форме. Повторите запрос или измените текст.');
      setParsed(first);
    } catch (e) {
      if (!isStopped(e)) { setError(e instanceof Error ? e.message : 'ИИ не ответил.'); void check(); }
    } finally { if (stop.current === ctl) setBusy(false); }
  };

  // 8.10: «Развить с ИИ» без формы — один запрос согласия на чтение карты, затем ИИ сам добавляет ветки.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!auto || autoStarted.current || !consent || !status?.ready) return;
    autoStarted.current = true;
    void run();
    // run меняется на каждом рендере; запуск один раз за окно.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, consent, status]);

  const apply = () => {
    if (!parsed) return;
    if (parsed.type === 'graph') {
      const roots = finalize(parsed.graph.roots, removed, edit), keep = ids(roots);
      const links = parsed.graph.links.filter((l) => keep.has(l.from) && keep.has(l.to) && !off.has(`${l.from}>${l.to}`));
      onApply({ kind, graph: { roots, links }, name: parsed.name, center: kind === 'project', placement: kind === 'develop' ? placement : undefined });
    } else {
      onApply({ kind, texts: [...picked].map((i) => parsed.items[i]).filter(Boolean), asNodes: kind === 'brainstorm' && asNodes });
    }
  };

  // 8.10: после ответа в автоматическом режиме результат сразу уходит в карту (без правки).
  useEffect(() => {
    if (auto && parsed) apply();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, parsed]);

  if (auto) {
    const card = (
      <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4" onPointerDown={(e) => { e.stopPropagation(); }}>
        <div role="dialog" aria-modal="true" aria-label={cfg.title} data-testid="ai-auto-card" className="w-full max-w-[380px] space-y-3 rounded-2xl border border-white/15 bg-slate-950/95 p-4 text-slate-100 shadow-2xl">
          <div className="flex items-start gap-2">
            <Brain size={18} className="mt-0.5 shrink-0 text-cyan-300" />
            <div className="min-w-0 flex-1"><h2 className="text-[14px] font-bold">Развить с ИИ{node ? `: ${node.text}` : ''}</h2></div>
          </div>
          {!consent && <>
            <p className="text-[12px] leading-snug text-slate-300" data-testid="ai-auto-consent-text">ИИ получит тексты узлов этой карты: названия, заметки, задачи, сроки, а также родительский и дочерние узлы выбранного узла и связи между ними. Тексты уйдут на ИИ, который работает на сервере ТЕНТАКЛИ (Ollama), и не сохраняются. В журнал пишется только факт обращения. Разрешение относится только к этой карте и хранится в этом браузере.</p>
            <div className="flex gap-2">
              <button type="button" data-testid="ai-auto-allow" onClick={() => setConsent(fnScope, true)} className="flex-1 rounded-xl bg-indigo-400 py-2 text-[12.5px] font-bold text-slate-950 hover:bg-indigo-300">Разрешить и развить</button>
              <button type="button" onClick={onClose} className="rounded-xl border border-white/20 px-3 py-2 text-[12.5px]">Отмена</button>
            </div>
          </>}
          <div className="flex items-center gap-2 text-[11.5px] text-slate-300" role="radiogroup" aria-label="Куда добавить результат" data-testid="ai-auto-placement">
            <span>Куда:</span>
            {(['inside', 'beside'] as Placement[]).map((p) => (
              <button key={p} type="button" role="radio" aria-checked={placement === p} data-testid={`ai-auto-placement-${p}`} onClick={() => setPlacement(p)}
                className={`rounded-full border px-2 py-0.5 ${placement === p ? 'border-cyan-300 bg-cyan-300/15 text-cyan-100' : 'border-white/20 text-slate-300'}`}>
                {p === 'inside' ? 'внутрь узла' : 'рядом с узлом'}
              </button>
            ))}
          </div>
          {consent && !status && <p className="flex items-center gap-2 text-[12.5px] text-slate-300"><LoaderCircle size={14} className="animate-spin" />Проверяем ИИ…</p>}
          {consent && status && !status.ready && <>
            <AiState status={status} onCheck={() => { void check(); }} />
            <button type="button" onClick={onClose} className="w-full rounded-xl border border-white/20 py-2 text-[12.5px]">Закрыть</button>
          </>}
          {consent && status?.ready && error && <>
            <p role="alert" className="text-[12.5px] text-rose-300">{error}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => { autoStarted.current = false; setError(''); void run(); }} className="flex-1 rounded-xl bg-indigo-400 py-2 text-[12.5px] font-bold text-slate-950">Повторить</button>
              <button type="button" onClick={onClose} className="rounded-xl border border-white/20 px-3 py-2 text-[12.5px]">Закрыть</button>
            </div>
          </>}
          {consent && status?.ready && !error && <>
            <p className="flex items-center gap-2 text-[12.5px] text-slate-300"><LoaderCircle size={14} className="animate-spin" />ИИ добавляет ветки и задачи по теме узла…</p>
            <button type="button" onClick={() => { stop.current?.abort(); onClose(); }} className="w-full rounded-xl border border-white/20 py-2 text-[12.5px]">Остановить</button>
          </>}
        </div>
      </div>
    );
    return createPortal(card, document.body);
  }

  const tree = (items: Item[], depth = 0) => items.map((item) => (
    <li key={item.id} style={{ marginLeft: depth * 14 }} data-testid="ai-build-item">
      <div className="flex items-center gap-1.5">
        <input aria-label="Текст узла" value={edit[item.id] ?? item.text} onChange={(e) => setEdit((x) => ({ ...x, [item.id]: e.target.value }))} className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/25 px-2 py-1 text-[12.5px] outline-none focus:border-cyan-300" />
        <button type="button" aria-label={`Убрать ${item.text}`} data-testid="ai-build-remove" onClick={() => setRemoved((r) => new Set(r).add(item.id))} className="rounded p-1 text-slate-400 hover:text-rose-300"><X size={13} /></button>
      </div>
      {item.tasks.length > 0 && <p className="mt-0.5 pl-1 text-[11px] text-slate-400">{item.tasks.map((t) => t.text).join(' · ')}</p>}
      {item.note && <p className="pl-1 text-[11px] text-slate-400">{item.note}</p>}
      {item.children.length > 0 && <ul className="mt-1 space-y-1">{tree(item.children, depth + 1)}</ul>}
    </li>
  ));

  const button = 'rounded-xl bg-indigo-400 px-3 py-2 text-[12.5px] font-bold text-slate-950 hover:bg-indigo-300 disabled:opacity-40';
  const preview = parsed?.type === 'graph' ? parsed : null;
  const keep = preview ? ids(finalize(preview.graph.roots, removed, edit)) : new Set<string>();
  const shownLinks = preview ? preview.graph.links.filter((l) => keep.has(l.from) && keep.has(l.to)) : [];
  const names = new Map(preview ? flat(preview.graph.roots).map((i) => [i.id, edit[i.id] ?? i.text] as const) : []);
  const apply2 = kind === 'names' ? 'Выберите название' : kind === 'brainstorm' ? (asNodes ? 'Добавить выбранные как ветки' : 'Добавить выбранные как задачи') : 'Применить';

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[3px]" onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={cfg.title} data-testid="ai-build-dialog" className="thin-scroll max-h-[92vh] w-full max-w-[520px] space-y-3.5 overflow-y-auto rounded-2xl border border-indigo-400/45 bg-[#101a30] p-5 text-slate-100 shadow-2xl">
        <div className="flex items-start gap-2">
          <Brain size={18} className="mt-0.5 shrink-0 text-cyan-300" />
          <div className="min-w-0 flex-1"><h2 className="text-[15px] font-bold">{cfg.title}</h2><p className="text-[12px] text-slate-400">{cfg.hint}</p></div>
          <button type="button" aria-label="Закрыть" onClick={onClose} className="rounded p-1 text-slate-400 hover:text-white"><X size={16} /></button>
        </div>

        {!parsed && <>
          <label className="block text-[12px] text-slate-300">{cfg.label}
            <textarea data-testid="ai-build-input" rows={kind === 'protocol' || kind === 'gdd' ? 6 : 3} maxLength={20_000} value={input} onChange={(e) => setInput(e.target.value)} placeholder={cfg.placeholder} className="mt-1 w-full resize-y rounded-xl border border-white/15 bg-black/25 p-2.5 text-[13px] outline-none focus:border-cyan-300" />
          </label>
          <ConsentSwitch scope={fnScope} label={cfg.consent} />
          {!consent && <p role="note" className="text-[11.5px] text-amber-100">Разрешите ИИ прочитать текст, чтобы запустить эту функцию.</p>}
          <AiState status={status} onCheck={() => { void check(); }} />
          <button type="button" disabled={!can} data-testid="ai-build-run" onClick={() => { void run(); }} className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-400 py-2.5 text-[13px] font-bold text-slate-950 hover:bg-indigo-300 disabled:cursor-not-allowed disabled:opacity-40">
            {busy && <LoaderCircle size={14} className="animate-spin" />}{busy ? 'ИИ думает…' : cfg.cta}
          </button>
          {busy && <button type="button" onClick={() => { stop.current?.abort(); setBusy(false); }} className="w-full rounded-xl border border-white/20 py-2 text-[12.5px]">Остановить</button>}
          {error && <p role="alert" className="rounded-lg bg-rose-500/15 px-3 py-2 text-[12px] text-rose-100">{error}</p>}
        </>}

        {preview && <div data-testid="ai-build-preview" className="space-y-3 border-t border-white/10 pt-3">
          <p className="text-[12px] text-slate-300">Превью: поправьте текст, уберите лишнее. Пунктирные связи применяются только с галочкой.</p>
          <ul className="space-y-1.5">{tree(preview.graph.roots)}</ul>
          {shownLinks.length > 0 && <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Связи</div>
            {shownLinks.map((l) => {
              const key = `${l.from}>${l.to}`;
              return <label key={key} className="flex cursor-pointer items-center gap-2 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-[12.5px]">
                <input type="checkbox" data-testid="ai-build-link" checked={!off.has(key)} onChange={(e) => setOff((o) => { const n = new Set(o); if (e.target.checked) n.delete(key); else n.add(key); return n; })} className="accent-cyan-300" />
                <span>{names.get(l.from)} → {names.get(l.to)}</span>
              </label>;
            })}
          </div>}
          {kind === 'develop' && node && <div className="space-y-1.5" role="radiogroup" aria-label="Куда добавить результат">
            <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Куда добавить</div>
            {([['inside', 'Внутри ветки как подзадачи', `Станут подзадачами «${node.text}».`], ['beside', 'От ветки как новые ветвления-задачи', `Станут соседями «${node.text}» под его родителем.`]] as const).map(([v, label, hint]) => <label key={v} className="flex cursor-pointer items-start gap-2 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-[12.5px]">
              <input type="radio" name="ai-placement" role="radio" aria-checked={placement === v} data-testid={`ai-build-placement-${v}`} checked={placement === v} onChange={() => setPlacement(v)} className="mt-0.5 accent-cyan-300" />
              <span><span className="font-semibold">{label}</span><span className="block text-[11px] text-slate-400">{hint}</span></span>
            </label>)}
          </div>}
          <div className="flex flex-wrap gap-2">
            <button type="button" data-testid="ai-build-apply" className={button} disabled={keep.size === 0} onClick={apply}>{apply2}</button>
            <button type="button" onClick={onClose} className="rounded-xl border border-white/20 px-3 py-2 text-[12.5px] font-semibold hover:bg-white/5">Отменить</button>
          </div>
        </div>}

        {parsed?.type === 'list' && <div data-testid="ai-build-list" className="space-y-2 border-t border-white/10 pt-3">
          {kind === 'names' ? <p className="text-[12px] text-slate-300">Нажмите вариант, чтобы применить его.</p> : <p className="text-[12px] text-slate-300">Отметьте лучшие идеи. Они станут задачами узла, а если выбрать ниже — ветками.</p>}
          {kind === 'brainstorm' && <div role="radiogroup" aria-label="Куда добавить идеи" className="flex gap-1 rounded-xl bg-black/25 p-1">
            {([[false, 'Как задачи узла'], [true, 'Как ветки (узлы)']] as const).map(([v, label]) => <button key={label} type="button" role="radio" aria-checked={asNodes === v} data-testid={`ai-build-as-${v ? 'nodes' : 'tasks'}`} onClick={() => setAsNodes(v)} className={`flex-1 rounded-lg px-2 py-1.5 text-[12px] font-semibold ${asNodes === v ? 'bg-indigo-400/30 text-white' : 'text-slate-400 hover:text-white'}`}>{label}</button>)}
          </div>}
          <ul className="space-y-1.5">{parsed.items.map((x, i) => <li key={x}>
            {kind === 'names'
              ? <button type="button" data-testid="ai-build-name" onClick={() => onApply({ kind, picked: x })} className="w-full rounded-lg bg-white/[0.05] px-3 py-2 text-left text-[13px] hover:bg-cyan-300/15">{x}</button>
              : <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-[12.5px] leading-snug">
                <input type="checkbox" data-testid="ai-build-idea" checked={picked.has(i)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(i); else n.delete(i); return n; })} className="mt-0.5 accent-cyan-300" />
                <span>{x}</span>
              </label>}
          </li>)}</ul>
          {kind === 'names' && <button type="button" data-testid="ai-build-more" disabled={busy} onClick={() => { void run(); }} className="w-full rounded-xl border border-white/20 py-2 text-[12.5px] hover:bg-white/5 disabled:opacity-40">Ещё варианты</button>}
          {kind !== 'names' && <div className="flex flex-wrap gap-2">
            <button type="button" data-testid="ai-build-apply" className={button} disabled={picked.size === 0} onClick={apply}>{apply2} ({picked.size})</button>
            <button type="button" onClick={onClose} className="rounded-xl border border-white/20 px-3 py-2 text-[12.5px] font-semibold hover:bg-white/5">Отменить</button>
          </div>}
        </div>}
      </div>
    </div>,
    document.body
  );
}
