import { useState, type FormEvent } from 'react';
import { CornerDownRight, MessageSquare, SendHorizontal, Trash2, X } from 'lucide-react';
import type { Member } from '@/collab/protocol';
import { useComments, type OpenComment } from '@/collab/client/comments';
import { ForeignText } from './AiParts';
import type { ThemeDef } from '../types/mindmap';

const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function NodeComments({ projectId, nodeId, theme, accentColor, members, me, isOwner }: { projectId: string | null; nodeId: string; theme: ThemeDef; accentColor: string; members: Member[]; me: string | null; isOwner: boolean }) {
  const { items, error, add, remove } = useComments(projectId, nodeId);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<OpenComment | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const typed = /@([^\s@]*)$/.exec(text)?.[1].toLocaleLowerCase('ru');
  const hints = typed === undefined ? [] : members.filter((m) => m.id !== me && m.name.toLocaleLowerCase('ru').startsWith(typed)).slice(0, 5);
  const send = (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true); setProblem('');
    void add(text.trim(), replyTo?.id ?? null, members.map((m) => ({ id: m.id, name: m.name }))).then(() => { setText(''); setReplyTo(null); }, (x: Error) => setProblem(x.message)).finally(() => setBusy(false));
  };
  const ids = new Set(items.map((c) => c.id));
  const roots = items.filter((c) => !c.parentId || !ids.has(c.parentId));
  const row = (c: OpenComment, depth: number): React.ReactNode => <li key={c.id} data-testid="comment" style={{ marginLeft: Math.min(depth, 3) * 12 }}>
    <div className="group rounded-lg px-2 py-1.5" style={{ background: theme.isDark ? 'rgba(255,255,255,.04)' : 'rgba(15,23,42,.04)' }}>
      <div className="flex items-center gap-1.5 text-[10px]" style={{ color: theme.textMuted }}><b className="min-w-0 truncate" style={{ color: theme.text }}>{c.authorName}</b><span className="shrink-0">{when(c.createdAt)}</span>
        <button type="button" onClick={() => setReplyTo(c)} aria-label={`Ответить: ${c.authorName}`} className="ml-auto rounded p-0.5 hover:bg-sky-500/15"><CornerDownRight size={11} /></button>
        {(c.authorId === me || isOwner) && <button type="button" onClick={() => { void remove(c.id).catch((x: Error) => setProblem(x.message)); }} aria-label="Удалить комментарий" className="rounded p-0.5 text-rose-400 hover:bg-rose-500/15"><Trash2 size={11} /></button>}
      </div>
      <p className="whitespace-pre-wrap break-words text-[11.5px] leading-snug" style={{ color: theme.text }}>{c.unreadable ? <i style={{ color: theme.textMuted }}>Нет ключа, чтобы прочитать</i> : <ForeignText id={`comment:${c.id}`} text={c.text} />}</p>
    </div>
    {items.some((x) => x.parentId === c.id) && <ul className="mt-1 space-y-1">{items.filter((x) => x.parentId === c.id).map((x) => row(x, depth + 1))}</ul>}
  </li>;
  return <div className="space-y-2 border-t pt-2.5" style={{ borderColor: theme.border }} data-testid="node-comments">
    <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: theme.text }}><MessageSquare className="h-3.5 w-3.5" style={{ color: accentColor }} />Комментарии<span className="font-mono text-[10px] font-normal" style={{ color: theme.textMuted }}>{items.length || ''}</span></div>
    {!projectId ? <p className="text-[10.5px]" style={{ color: theme.textMuted }}>Комментарии появятся, когда карта сохранится на сервере. Для этого нужен вход в аккаунт.</p> : <>
      {roots.length > 0 && <ul className="thin-scroll max-h-64 space-y-1 overflow-y-auto">{roots.map((c) => row(c, 0))}</ul>}
      {replyTo && <div className="flex items-center gap-1 text-[10px]" style={{ color: theme.textMuted }}>Ответ для {replyTo.authorName}<button type="button" aria-label="Отменить ответ" onClick={() => setReplyTo(null)}><X size={11} /></button></div>}
      {hints.length > 0 && <div className="flex flex-wrap gap-1">{hints.map((m) => <button key={m.id} type="button" onClick={() => setText((t) => `${t.replace(/@[^\s@]*$/, '')}@${m.name} `)} className="rounded-full border px-2 py-0.5 text-[10px]" style={{ borderColor: theme.border, color: accentColor }}>@{m.name}</button>)}</div>}
      <form onSubmit={send} className="flex items-end gap-1.5">
        <textarea rows={2} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(); }} aria-label="Текст комментария" placeholder="Комментарий. @имя — упомянуть" className="min-w-0 flex-1 resize-y rounded-lg border px-2 py-1.5 text-[11.5px] focus:outline-none" style={{ borderColor: theme.border, background: theme.isDark ? 'rgba(0,0,0,.24)' : '#fff', color: theme.text }} />
        <button disabled={busy || !text.trim()} aria-label="Отправить комментарий" title="Отправить (Ctrl+Enter)" className="rounded-lg p-2 disabled:opacity-40" style={{ background: accentColor, color: '#0b1420' }}><SendHorizontal size={13} /></button>
      </form>
    </>}
    {(problem || error) && <p role="alert" className="text-[10.5px] text-rose-400">{problem || error}</p>}
  </div>;
}
