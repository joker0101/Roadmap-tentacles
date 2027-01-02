import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Brain, LoaderCircle, X } from 'lucide-react';
import { parseTaskTree, type TaskTreeItem } from '@/collab/ai-actions';
import { DESCRIBE_PROMPT, looseJson, nodeContext, type NodeCtxSource, TASKS_PROMPT } from '@/collab/ai-text';
import { askAi, isStopped, useAiStatus, useConsent, type AiScope } from '@/collab/client/ai';
import type { MindNode } from '../types/mindmap';
import { AiState, ConsentSwitch } from './AiParts';

/** 8.08: «Развить с ИИ» стало деревом (AiBuild). Здесь остаются описание узла и задачи из текста. */
const MODES = [['describe', 'Описание узла'], ['tasks', 'Задачи из текста']] as const;
type Mode = (typeof MODES)[number][0];
type Result = { mode: 'tasks'; tree: TaskTreeItem[] } | { mode: 'describe'; text: string };
/** Строки дерева с ключами-путями («0», «0.1», «0.1.0»): снятая галочка убирает и узел, и его подзадачи. */
const rows = (items: TaskTreeItem[], prefix: string, depth = 0): Array<{ key: string; text: string; depth: number }> =>
  items.flatMap((it, i) => { const key = prefix ? `${prefix}.${i}` : `${i}`; return [{ key, text: it.text, depth }, ...rows(it.children, key, depth + 1)]; });
const keepChecked = (items: TaskTreeItem[], off: Set<string>, prefix = ''): TaskTreeItem[] =>
  items.flatMap((it, i) => { const key = prefix ? `${prefix}.${i}` : `${i}`; return off.has(key) ? [] : [{ text: it.text, children: keepChecked(it.children, off, key) }]; });

/** Описание и задачи: предложения для узла. Ничего не меняется, пока человек не нажмёт кнопку. */
export function AiAssist({ node, map, scope, onAddNodes, onNote, onClose }: { node: MindNode; map?: NodeCtxSource; scope: AiScope; onAddNodes: (tree: TaskTreeItem[]) => boolean; /** Дописать текст в описание узла. */ onNote: (text: string) => boolean; onClose: () => void }) {
  const { status, check } = useAiStatus();
  const consent = useConsent(scope);
  const [mode, setMode] = useState<Mode>('describe');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [added, setAdded] = useState<string[]>([]);
  const stop = useRef<AbortController | null>(null), closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); e.stopImmediatePropagation(); }; window.addEventListener('keydown', key, true); return () => { window.removeEventListener('keydown', key, true); stop.current?.abort(); }; }, []);
  const drop = () => { setResult(null); setOff(new Set()); setAdded([]); setError(''); };
  // Свой текст из поля — не содержимое карты, разрешение для него не нужно.
  const content = mode === 'describe', can = Boolean(status?.ready) && !busy && (!content || consent) && (mode !== 'tasks' || prompt.trim().length > 0);
  const run = async () => {
    const ctl = new AbortController(); stop.current = ctl; drop(); setBusy(true);
    // 8.09 П3: полный контекст узла (текст, описание, задачи, дети, родитель, связи). Без согласия тексты скрыты.
    const ctx = map ? nodeContext(map, node.id, consent) : '';
    const about = ctx || `Название: ${node.text}\nОписание: ${node.note?.trim() || 'нет'}`;
    const direction = prompt.trim() ? `\nНаправление: ${prompt.trim()}` : '';
    const ask = () => askAi({
      scope, signal: ctl.signal, content, purpose: mode,
      // 8.10: задачи — только по теме выбранного узла (тема вшита в запрос и в системный промпт).
      system: mode === 'describe' ? DESCRIBE_PROMPT : `${TASKS_PROMPT}\nТема: «${node.text.replace(/\s+/g, ' ').trim().slice(0, 200)}». Все задачи должны относиться к этой теме. Не предлагай задачи других тем и задачи из соседних узлов.` + (ctx ? `\n\nКонтекст узла (ориентир для формулировок; задачи берите только из текста):\n${ctx}` : ''),
      prompt: mode === 'tasks' ? `Тема узла: «${node.text.replace(/\s+/g, ' ').trim().slice(0, 200)}».\nТекст для задач:\n${prompt.trim()}` : `${about}${direction}`, json: mode !== 'describe',
    });
    try {
      if (mode === 'describe') { const text = (await ask()).trim(); if (!text) throw new Error('ИИ вернул пустой ответ. Повторите запрос.'); setResult({ mode, text }); return; }
      const tree = parseTaskTree(looseJson(await ask())) ?? parseTaskTree(looseJson(await ask()));
      if (!tree) throw new Error('ИИ ответил не по форме. Повторите запрос или измените направление.');
      setResult({ mode: 'tasks', tree });
    } catch (e) { if (!isStopped(e)) { setError(e instanceof Error ? e.message : 'ИИ не ответил.'); void check(); } }
    finally { if (stop.current === ctl) setBusy(false); }
  };
  const mark = (what: string, ok: boolean) => { if (ok) setAdded((a) => [...a, what]); };
  /** 8.2.4: задачи — дочерние узлы выбранной ветки; подзадачи 1 и 2 уровня — их дети. Галочки сохраняют структуру. */
  const addTasks = (tree: TaskTreeItem[]) => { if (onAddNodes(keepChecked(tree, off))) mark('tasks', true); };
  const addNote = (text: string, what: string) => mark(what, onNote(text));
  const button = 'rounded-xl bg-indigo-400 px-3 py-2 text-[12.5px] font-bold text-slate-950 hover:bg-indigo-300 disabled:opacity-40';
  return createPortal(<div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[3px]" onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-label="Описание и задачи с ИИ" data-testid="ai-dialog" className="thin-scroll max-h-[92vh] w-full max-w-[480px] space-y-3.5 overflow-y-auto rounded-2xl border border-indigo-400/45 bg-[#101a30] p-5 text-slate-100 shadow-2xl">
      <div className="flex items-start gap-2"><Brain size={18} className="mt-0.5 shrink-0 text-cyan-300" /><div className="min-w-0 flex-1"><h2 className="text-[15px] font-bold">Описание и задачи с ИИ</h2><p className="truncate text-[12px] text-slate-400">{node.text}</p></div><button type="button" aria-label="Закрыть" onClick={onClose} className="rounded p-1 text-slate-400 hover:text-white"><X size={16} /></button></div>
      <div role="tablist" aria-label="Что сделать" className="grid grid-cols-2 gap-1 rounded-xl bg-black/25 p-1">{MODES.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={mode === id} data-testid={`ai-mode-${id}`} disabled={busy} onClick={() => { setMode(id); drop(); }} className={`rounded-lg px-1 py-1.5 text-[12px] font-semibold ${mode === id ? 'bg-indigo-400/30 text-white' : 'text-slate-400 hover:text-white'}`}>{label}</button>)}</div>
      <label className="block text-[12px] text-slate-300">{mode === 'tasks' ? 'Текст: письмо, заметка, протокол' : 'Направление (необязательно)'}
        <textarea autoFocus rows={mode === 'tasks' ? 6 : 3} maxLength={mode === 'tasks' ? 20_000 : 2000} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={mode === 'tasks' ? 'Вставьте текст, ИИ найдёт в нём задачи' : 'Например: сделай упор на печать без поддержек'} className="mt-1 w-full resize-y rounded-xl border border-indigo-400/30 bg-slate-950/50 p-2.5 text-[13px] outline-none focus:border-cyan-300" /></label>
      {content && <ConsentSwitch scope={scope} />}
      {content && !consent && <p role="note" className="text-[11.5px] text-amber-100">Чтобы описать узел, ИИ нужно прочитать его название и описание. Включите разрешение.</p>}
      <AiState status={status} onCheck={() => { void check(); }} />
      <button type="button" disabled={!can} data-testid="ai-generate" onClick={() => { void run(); }} className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-400 py-2.5 text-[13px] font-bold text-slate-950 hover:bg-indigo-300 disabled:cursor-not-allowed disabled:opacity-40">{busy && <LoaderCircle size={14} className="animate-spin" />}{busy ? 'ИИ думает…' : result ? 'Сгенерировать ещё раз' : 'Сгенерировать'}</button>
      {busy && <button type="button" onClick={() => { stop.current?.abort(); setBusy(false); }} className="w-full rounded-xl border border-white/20 py-2 text-[12.5px]">Остановить</button>}
      {error && <p role="alert" className="rounded-lg bg-rose-500/15 px-3 py-2 text-[12px] text-rose-100">{error}</p>}
      {result && <div data-testid="ai-result" className="space-y-3 border-t border-white/10 pt-3">
        {result.mode === 'describe' ? <p className="whitespace-pre-wrap rounded-lg bg-white/[0.04] p-2.5 text-[12.5px] leading-relaxed">{result.text}</p> : <ul className="space-y-1" data-testid="ai-task-tree">{rows(result.tree, '').map((r) => <li key={r.key} style={{ paddingLeft: `${r.depth * 16}px` }}><label className="flex cursor-pointer items-start gap-2 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-[12.5px] leading-snug"><input type="checkbox" aria-label={r.text} checked={!off.has(r.key)} onChange={() => setOff((s) => { const n = new Set(s); if (!n.delete(r.key)) n.add(r.key); return n; })} className="mt-0.5 shrink-0 accent-cyan-300" />{r.depth > 0 && <span className="shrink-0 text-slate-500">↳</span>}{r.text}</label></li>)}</ul>}
        <div className="flex flex-wrap gap-2">
          {result.mode === 'describe' ? <button type="button" className={button} disabled={added.includes('note')} onClick={() => addNote(result.text, 'note')}>{added.includes('note') ? 'Добавлено' : 'Добавить в описание'}</button>
            : <button type="button" className={button} disabled={added.includes('tasks') || !keepChecked(result.tree, off).length} onClick={() => { if (result.mode === 'tasks') addTasks(result.tree); }}>{added.includes('tasks') ? 'Задачи добавлены' : 'Добавить задачи'}</button>}
          <button type="button" onClick={added.length ? onClose : drop} className="rounded-xl border border-white/20 px-3 py-2 text-[12.5px] font-semibold hover:bg-white/5">{added.length ? 'Готово' : 'Отклонить'}</button>
        </div>
      </div>}
    </div>
  </div>, document.body);
}
