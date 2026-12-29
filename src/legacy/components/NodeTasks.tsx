import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CalendarClock, CheckSquare, Plus, Trash2 } from 'lucide-react';
import type { Member } from '@/collab/protocol';
import { dueState, dueText, ownTasks } from '@/collab/deadlines';
import { DatePicker } from './DatePicker';
import { ProgressRing } from './ProgressRing';
import { ALL_STATUS_ORDER, type MindNode, NODE_STATUS_META, type NodeStatus, type ThemeDef, uid } from '../types/mindmap';

/** 8.2.4: «Добавить задачу» из меню открывает заметку и сразу просит поле; блок задач может смонтироваться позже — запрос ждёт его. */
let focusRequested = false;
export function requestNewTaskFocus() {
  focusRequested = true;
  window.dispatchEvent(new CustomEvent('tentacles:focus-new-task'));
}

export const DUE_COLOR = { overdue: '#fb7185', soon: '#fbbf24', later: '#7dd3fc', done: '#34d399' } as const;

export function NodeTasks({ node, theme, accentColor, members, onUpdate }: { node: MindNode; theme: ThemeDef; accentColor: string; members: Member[]; onUpdate: (patch: Partial<MindNode>) => void }) {
  const [draft, setDraft] = useState('');
  /** 8.2.4: поле новой задачи не висит в заметке — открывается кнопкой «+» в заголовке «Задачи». */
  const [adding, setAdding] = useState(false);
  // 8.10: выделение задач Ctrl/⌘-кликом и пакетные действия над ним.
  const [picked, setPicked] = useState<string[]>([]);
  const draftRef = useRef<HTMLInputElement>(null);
  // 8.08: «Добавить задачу» из контекстного меню ставит фокус в поле новой задачи.
  useEffect(() => {
    if (focusRequested) { focusRequested = false; setAdding(true); window.setTimeout(() => draftRef.current?.focus(), 120); }
  }, []);
  useEffect(() => {
    const focus = () => { setAdding(true); window.setTimeout(() => draftRef.current?.focus(), 120); };
    window.addEventListener('tentacles:focus-new-task', focus);
    return () => window.removeEventListener('tentacles:focus-new-task', focus);
  }, []);
  const tasks = node.tasks ?? [];
  const { done, total } = ownTasks(node);
  const state = dueState(node);
  const set = (next: typeof tasks) => onUpdate({ tasks: next.length ? next : undefined });
  const add = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || tasks.length >= 200) return;
    set([...tasks, { id: uid('task'), text: text.slice(0, 500), done: false }]);
    setDraft('');
    draftRef.current?.focus();
  };
  const box = { borderColor: theme.border, backgroundColor: theme.isDark ? '#101b2c' : '#ffffff', color: theme.text, colorScheme: theme.isDark ? 'dark' : 'light' } as const;
  const control = 'w-full min-w-0 rounded-lg border px-2 py-1.5 text-[11px] focus:outline-none';
  return <div className="space-y-2 border-t pt-2.5" style={{ borderColor: theme.border }} data-testid="node-tasks">
    <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: theme.text }}>
      <CheckSquare className="h-3.5 w-3.5" style={{ color: accentColor }} />Задачи
      <button type="button" aria-label="Добавить задачу" title="Добавить задачу" aria-expanded={adding} onClick={() => { setAdding(true); window.setTimeout(() => draftRef.current?.focus(), 60); }} className="ml-auto grid h-6 w-6 place-items-center rounded-md border" style={{ borderColor: theme.border, color: accentColor }}><Plus size={13} /></button>
      {total > 0 && <span data-testid="node-progress" ><svg width="34" height="34" viewBox="0 0 34 34" role="img" aria-label={`Готово ${done} из ${total}`}><ProgressRing cx={17} cy={17} done={done} total={total} color={accentColor} text={theme.text} /></svg></span>}
      {state && node.dueAt && <span data-testid="due-badge" className="flex items-center gap-1 rounded-full px-1.5 py-px text-[10px] font-semibold" style={{ background: `${DUE_COLOR[state]}22`, color: DUE_COLOR[state] }}><CalendarClock size={11} />{state === 'overdue' ? 'просрочено · ' : ''}{dueText(node.dueAt)}</span>}
    </div>
    {total > 0 && <div className="h-1 overflow-hidden rounded-full" style={{ background: theme.border }}><div className="h-full rounded-full transition-[width]" style={{ width: `${done / total * 100}%`, background: '#34c99b' }} /></div>}
    <div className="grid grid-cols-2 gap-2">
      <label className="text-[10px]" style={{ color: theme.textMuted }}>Статус
        <select aria-label="Статус узла" value={node.status} onChange={(e) => onUpdate({ status: e.target.value as NodeStatus })} className={control} style={box}>{ALL_STATUS_ORDER.map((s) => <option key={s} value={s}>{NODE_STATUS_META[s].label}</option>)}</select></label>
      <div className="text-[10px]" style={{ color: theme.textMuted }}>Срок
        <DatePicker label="Срок узла" value={node.dueAt} onChange={(dueAt) => onUpdate({ dueAt })} /></div>
    </div>
    {members.length > 1 && <label className="block text-[10px]" style={{ color: theme.textMuted }}>Исполнитель
      <select aria-label="Исполнитель" value={node.assigneeId ?? ''} onChange={(e) => onUpdate({ assigneeId: e.target.value || undefined })} className={control} style={box}>
        <option value="">Не назначен</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        {node.assigneeId && !members.some((m) => m.id === node.assigneeId) && <option value={node.assigneeId}>Бывший участник</option>}
      </select></label>}
    {tasks.length > 0 && <ul className="thin-scroll max-h-52 space-y-1 overflow-y-auto">
      {tasks.map((t) => <li key={t.id} className={`flex items-start gap-1.5 rounded text-[11.5px] ${picked.includes(t.id) ? 'ring-1 ring-sky-400/70' : ''}`} data-testid="task-item" data-picked={picked.includes(t.id) || undefined}
        onClick={(e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setPicked((p) => (p.includes(t.id) ? p.filter((x) => x !== t.id) : [...p, t.id])); } }}>
        <input type="checkbox" aria-label={`Готово: ${t.text}`} checked={t.done} onChange={() => set(tasks.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))} className="mt-1 shrink-0" style={{ accentColor: '#34c99b' }} />
        <textarea rows={1} data-tr-key={`task:${t.id}`} data-tr-original={t.text} aria-label="Текст задачи" maxLength={500} value={t.text} onChange={(e) => set(tasks.map((x) => (x.id === t.id ? { ...x, text: e.target.value.replace(/\n/g, ' ') } : x)))}
          className={`field-sizing-content min-w-0 flex-1 resize-none rounded bg-transparent px-1 py-0.5 focus:outline-none ${t.done ? 'line-through opacity-60' : ''}`} style={{ color: theme.text }} />
        {t.dueAt && <span className="mt-1 shrink-0 text-[10px] tabular-nums" style={{ color: DUE_COLOR[t.done ? 'done' : dueState({ status: 'none', dueAt: t.dueAt })!] }}>{dueText(t.dueAt)}</span>}
        <DatePicker compact label={`Срок задачи: ${t.text}`} value={t.dueAt} onChange={(dueAt) => set(tasks.map((x) => (x.id === t.id ? { ...x, dueAt } : x)))} />
        <button type="button" aria-label={`Удалить задачу: ${t.text}`} onClick={() => set(tasks.filter((x) => x.id !== t.id))} className="rounded p-1 text-rose-400 opacity-70 hover:bg-rose-500/15 hover:opacity-100"><Trash2 size={12} /></button>
      </li>)}
    </ul>}
    {picked.length > 0 && <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]" data-testid="task-picked-bar" style={{ color: theme.textMuted }}>
      <span>Выбрано: {picked.length}</span>
      <button type="button" onClick={() => { set(tasks.map((x) => (picked.includes(x.id) ? { ...x, done: true } : x))); setPicked([]); }} className="rounded border px-1.5 py-0.5" style={{ borderColor: theme.border }}>Отметить выполненными</button>
      <button type="button" onClick={() => { set(tasks.filter((x) => !picked.includes(x.id))); setPicked([]); }} className="rounded border border-rose-400/50 px-1.5 py-0.5 text-rose-400">Удалить</button>
      <button type="button" onClick={() => setPicked([])} className="rounded px-1.5 py-0.5">Снять выделение</button>
    </div>}
    {adding && <form onSubmit={add} className="flex gap-1.5" data-testid="task-add-form">
      <input ref={draftRef} data-tr-key={`task-new:${node.id}`} value={draft} maxLength={500} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setAdding(false); setDraft(''); } }} placeholder="Текст задачи, Enter — добавить" aria-label="Новая задача" className={control} style={box} />
    </form>}
  </div>;
}
