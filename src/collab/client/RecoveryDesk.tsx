'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, Eye, FileText, KeyRound, MessageCircle, Network, X } from 'lucide-react';
import type { MindMapDoc } from '@/legacy/types/mindmap';
import type { ChatMessage } from '../protocol';
import { groupContext, LOCKED_CHAT, openMessage } from '../crypto/chat-seal';
import { fromB64, openEscrow, openSealed, publicKeyFromPrivate, wrapPrivateKey } from '../crypto/core';
import { isSealed, openDoc, openString } from '../crypto/envelope';
import { autoCheck, CHECK_ITEMS, collectDeskData, DATA_ITEMS, ITEM_LABEL, type CheckItem, type DataItem, type DeskPolicy, type DeskStatus } from '../crypto/recovery-desk';
import { api, sendJson } from './api';
import { confirmAction } from './Confirm';
import { body, caption, card, field, primary, Problem, secondary, Spin, useAction } from './EncryptionTab';
import { makeCode, ownerKeyFromPhrase } from './keyring';

interface Ticket {
  id: string; userName: string; login: string | null; lostEmail: string; contactEmail: string | null; createdAt: string; expiresAt: string; status: DeskStatus;
  wordOk: boolean; emailOk: boolean; hasAnswers: boolean; checks: Partial<Record<CheckItem, boolean>>; matched: number; thresholdOk: boolean;
  consent: { at: string; ip: string | null; device: string | null; textVersion: number } | null;
  waitUntil: string | null; waitSkipped: boolean; viewUntil: string | null; canView: boolean; canRestore: boolean; reason: string; escrow: 'none' | 'ready' | 'missing';
}
interface Desk { policy: DeskPolicy; tickets: Ticket[] }
interface Data {
  cabinet: { name: string; login: string | null; email: string | null; createdAt: string };
  maps: { id: string; title: string; keyVersion: number; role: string; updatedAt: string; inTrash: boolean; document: MindMapDoc }[];
  previous: { publicKey: string; escrow: string; maps: { projectId: string; keyVersion: number; wrapped: string }[]; dialogs: { groupId: string; keyVersion: number; wrapped: string }[] }[];
  grants: { projectId: string; keyVersion: number; wrapped: string }[];
  dialogs: { groupId: string; keyVersion: number; wrapped: string }[];
  chats: { id: string; title: string; emoji: string }[];
}
interface Opened {
  ticketId: string; until: number; data: Data; docs: { id: string; title: string; doc: MindMapDoc | null; role: string }[]; chats: { id: string; title: string; emoji: string }[];
  dialogKeys: Map<string, Uint8Array[]>; answers: Partial<Record<DataItem, string>>;
}
const STATUS: Record<DeskStatus, string> = { review: 'ждёт сверки', code_sent: 'код отправлен', resolved: 'доступ возвращён', cancelled: 'отменён', rejected: 'отказано', expired: 'срок истёк' };
const at = (iso: string) => new Date(iso).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });

export function RecoveryDesk() {
  const [desk, setDesk] = useState<Desk | null>(null);
  const [settings, setSettings] = useState<(DeskPolicy & { mailRecovery: boolean }) | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [phrase, setPhrase] = useState('');
  const [note, setNote] = useState('');
  // Ключ пользователя живёт только здесь, пока открыт просмотр, и затирается при закрытии.
  const userKey = useRef<Uint8Array | null>(null);
  const { busy, error, run } = useAction();
  const load = useCallback(async () => { setDesk(await api<Desk>('keys/tickets')); }, []);
  useEffect(() => { void run(async () => { await load(); setSettings(await api('keys/settings')); }); const t = setInterval(() => { void load().catch(() => {}); }, 30_000); return () => clearInterval(t); }, [load, run]);

  const close = useCallback(async (auto = false) => {
    const id = openedId.current;
    userKey.current?.fill(0); userKey.current = null; openedId.current = null; setOpened(null);
    if (id) await api(`keys/tickets/${id}/close${auto ? '?auto=1' : ''}`, { method: 'POST' }).catch(() => {});
    await load().catch(() => {});
  }, [load]);
  const openedId = useRef<string | null>(null);
  useEffect(() => () => { userKey.current?.fill(0); userKey.current = null; if (openedId.current) void api(`keys/tickets/${openedId.current}/close`, { method: 'POST' }).catch(() => {}); }, []);

  const open = (ticket: Ticket) => run(async () => {
    const owner = await ownerKeyFromPhrase(phrase);
    setPhrase('');
    try {
      const view = await api<{ until: string; keys: { escrow: string; publicKey: string } | null; answers: string | null }>(`keys/tickets/${ticket.id}/open`, { method: 'POST' });
      openedId.current = ticket.id;
      let pair: { publicKey: Uint8Array; privateKey: Uint8Array } | null = null;
      if (view.keys) {
        const privateKey = await openEscrow(owner.publicKey, owner.privateKey, view.keys.escrow).catch(() => { throw new Error('Копия ключа пользователя сделана прежним ключом владельца. Введите прежние слова или дождитесь, когда пользователь войдёт сам.'); });
        pair = { privateKey, publicKey: await publicKeyFromPrivate(privateKey) };
        userKey.current = privateKey;
      }
      const answers = view.answers ? JSON.parse(new TextDecoder().decode(await openSealed(owner.publicKey, owner.privateKey, view.answers).catch(() => new TextEncoder().encode('{}')))) as Opened['answers'] : {};
      const data = await api<Data>(`keys/tickets/${ticket.id}/data`);
      const unwrap = async (w: string) => { try { return w.startsWith('raw:') ? await fromB64(w.slice(4)) : pair ? await openSealed(pair.publicKey, pair.privateKey, w) : null; } catch { return null; } };
      const mapKeys = new Map<string, Uint8Array[]>(), dialogKeys = new Map<string, Uint8Array[]>();
      const add = (m: Map<string, Uint8Array[]>, id: string, key: Uint8Array | null) => { if (key) m.set(id, [...(m.get(id) ?? []), key]); };
      for (const g of [...data.grants].sort((a, b) => b.keyVersion - a.keyVersion)) add(mapKeys, g.projectId, await unwrap(g.wrapped));
      for (const g of [...data.dialogs].sort((a, b) => b.keyVersion - a.keyVersion)) add(dialogKeys, g.groupId, await unwrap(g.wrapped));
      // Пользователь создавал ключи заново: приватные карты прежних лет закрыты старым ключом, его копия тоже есть.
      for (const old of data.previous) {
        const oldKey = await openEscrow(owner.publicKey, owner.privateKey, old.escrow).catch(() => null);
        if (!oldKey) continue;
        const pub = await fromB64(old.publicKey), unseal = async (w: string) => openSealed(pub, oldKey, w).catch(() => null);
        for (const g of old.maps) add(mapKeys, g.projectId, await unseal(g.wrapped));
        for (const g of old.dialogs) add(dialogKeys, g.groupId, await unseal(g.wrapped));
        oldKey.fill(0);
      }
      const label = (m: Data['maps'][number], title: string) => `${title}${m.inTrash ? ' (в корзине)' : ''}`;
      const docs = data.maps.map((m) => {
        try { const doc = isSealed(m.document.title) ? openDoc({ ...m.document, id: m.id }, mapKeys.get(m.id) ?? []) : m.document; return { id: m.id, title: label(m, doc.title), doc, role: m.role }; }
        catch { return { id: m.id, title: label(m, m.role === 'owner' ? '🔒 Нет ключа' : '🔒 Чужая общая карта: пользователь ещё не получил ключ'), doc: null, role: m.role }; }
      });
      const chats = data.chats.map((c) => { if (!isSealed(c.title)) return c; try { return { ...c, title: openString(dialogKeys.get(c.id) ?? [], c.title, groupContext(c.id)) }; } catch { return { ...c, title: LOCKED_CHAT }; } });
      setOpened({ ticketId: ticket.id, until: Date.parse(view.until), data, docs, chats, dialogKeys, answers });
      setAsking(null); await load();
    } catch (e) { await close(); throw e; } finally { owner.privateKey.fill(0); }
  });
  const act = (id: string, action: string, init: RequestInit = { method: 'POST' }) => run(async () => { setDesk(await api<Desk>(`keys/tickets/${id}${action}`, init)); });
  const restore = (t: Ticket) => run(async () => {
    if (t.escrow !== 'none' && !userKey.current) throw new Error('Сначала введите ключ владельца: без него пользователь не получит свои данные.');
    if (!(await confirmAction({ title: 'Восстановить доступ?', text: `Код уйдёт на ${t.contactEmail}. С ним пользователь задаст новый пароль, а эта почта станет почтой аккаунта. Код действует 1 час.`, confirmText: 'Отправить код' }))) return;
    const code = makeCode();
    const wrap = userKey.current ? await wrapPrivateKey(code, userKey.current) : null;
    const { sentTo } = await api<{ sentTo: string }>(`keys/tickets/${t.id}/restore`, sendJson('POST', { code, wrap, reason: 'Запрос через «Не могу войти»' }));
    await close(); setNote(`Код отправлен на ${sentTo}. Он действует 1 час.`);
  });

  const current = opened && desk?.tickets.find((t) => t.id === opened.ticketId);
  const checks = opened ? autoCheck(opened.answers, collectDeskData(opened.docs.flatMap((d) => (d.doc ? [d.doc] : [])))) : null;
  const panel = (t: Ticket) => {
    const live = t.status === 'review' || t.status === 'code_sent', mine = opened?.ticketId === t.id;
    const hint = (k: CheckItem): { text: string; good: boolean | null } => {
      if (k === 'login') return { text: `${t.login}: такой аккаунт есть`, good: true };
      if (k === 'email') return { text: `${t.lostEmail}: ${t.emailOk ? 'совпала' : 'не совпала'}`, good: t.emailOk };
      if (k === 'word') return { text: t.wordOk ? 'совпало' : 'не указано или не совпало', good: t.wordOk };
      if (!mine) return { text: t.hasAnswers ? 'ответ откроется после ввода ключа' : 'нет ответа', good: null };
      const a = opened.answers[k as DataItem], best = checks![k as DataItem];
      if (!a) return { text: 'нет ответа', good: null };
      return { text: `«${a}» → ${best && best.score > 0.3 ? `похоже на «${best.value.slice(0, 80)}», ${Math.round(best.score * 100)}%` : 'ничего похожего'}`, good: Boolean(best?.ok) };
    };
    return <div className="space-y-2.5">
      <ul className="space-y-1">{CHECK_ITEMS.map((k) => { const h = hint(k); return <li key={k}><label className={`flex gap-2 rounded-lg px-2 py-1.5 text-[12px] ${h.good === true ? 'bg-emerald-400/10' : h.good === false ? 'bg-rose-500/10' : 'bg-white/[.03]'}`}>
        <input type="checkbox" className="mt-0.5" checked={t.checks[k] === true} disabled={!live || busy || (k === 'word' && !t.wordOk)} onChange={(e) => { void act(t.id, '', sendJson('PATCH', { checks: { ...t.checks, [k]: e.target.checked } })); }} />
        <span className="min-w-0 break-words"><b>{ITEM_LABEL[k]}</b>: {h.text}</span></label></li>; })}</ul>
      <p className={body} data-testid="desk-counter">Совпало из вопросов 5–8: <b>{t.matched} из {DATA_ITEMS.length}</b>, нужно {desk!.policy.minItems}. {t.thresholdOk ? <b className="text-emerald-300">Порог набран.</b> : 'Порог не набран: нужны логин и секретное слово либо совпадения из 5–8.'}</p>
      {live && <>
        <p className={body}>{t.waitSkipped ? 'Ожидание пропущено: личная уверенность.' : t.waitUntil && Date.parse(t.waitUntil) > Date.now() ? `Пользователь может отменить запрос до ${at(t.waitUntil)}.` : 'Время ожидания прошло.'}</p>
        {!t.waitSkipped && t.waitUntil && Date.parse(t.waitUntil) > Date.now() && <label className="flex gap-2 text-[12px]"><input type="checkbox" checked={false} disabled={!t.thresholdOk || busy} onChange={() => { void (async () => { if (await confirmAction({ title: 'Не ждать?', text: 'Делайте так, только если лично убедились, кто отправил запрос. В журнал попадёт запись «личная уверенность, период пропущен».', confirmText: 'Я уверен' })) await act(t.id, '/skip-wait'); })(); }} />Восстановить сразу после сверки</label>}
        <div className="flex flex-wrap gap-2">
          <button type="button" data-testid="desk-restore" className={primary} disabled={busy || !t.canRestore} title={t.reason} onClick={() => { void restore(t); }}>{busy ? <Spin /> : <Check size={14} />}Восстановить доступ</button>
          <button type="button" className={secondary} disabled={busy} onClick={() => { void (async () => { if (await confirmAction({ title: 'Отказать?', text: 'Данные останутся зашифрованными. Пользователю придёт письмо, что подтвердить аккаунт не удалось.', confirmText: 'Отказать', danger: true })) { if (mine) await close(); await act(t.id, '/reject'); } })(); }}>Отказать</button>
        </div>
        {!t.canRestore && <p className="text-[11px] text-slate-400">{t.reason}</p>}
      </>}
    </div>;
  };

  return <div className={card} data-testid="recovery-desk">
    <div className={caption}>Запросы «Не могу войти» · только владелец</div>
    {note && <p role="status" className="rounded-xl bg-emerald-500/15 px-3 py-2 text-[12px] text-emerald-300">{note}</p>}
    {!opened && <Problem>{error}</Problem>}
    {desk && !desk.tickets.length && <p className={body}>Запросов нет.</p>}
    {desk?.tickets.map((t) => <details key={t.id} className="rounded-xl border border-white/10 p-3" open={t.status === 'review'}>
      <summary className="cursor-pointer text-[12.5px]"><b>{t.login ?? t.userName}</b> · {STATUS[t.status]} · {at(t.createdAt)}</summary>
      <div className="mt-2 space-y-2.5">
        <p className={body}>Потерянная почта: {t.lostEmail}. Код уйдёт на: {t.contactEmail ?? '—'}. Срок запроса: до {at(t.expiresAt)}.</p>
        {t.consent && <p className="text-[11px] leading-snug text-slate-400">Согласие: {at(t.consent.at)}, IP {t.consent.ip}, текст версии {t.consent.textVersion}. {t.consent.device}</p>}
        {t.escrow === 'missing' && <p className="text-[12px] text-amber-200">Копии ключа этого пользователя нет: он не входил после создания ключа владельца. Открыть его данные нельзя.</p>}
        {t.canView && t.escrow !== 'missing' && (asking === t.id ? <form className="space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); void open(t); }}>
          <textarea required rows={3} value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder="24 слова ключа владельца" autoComplete="off" spellCheck={false} className={`${field} font-mono`} data-testid="owner-key-input" />
          <p className="text-[11px] text-slate-400">Слова остаются в этой вкладке и на сервер не уходят. Пользователь получит уведомление о просмотре.</p>
          <div className="flex gap-2"><button className={primary} disabled={busy}>{busy ? <Spin /> : <KeyRound size={14} />}Открыть</button><button type="button" className={secondary} onClick={() => { setAsking(null); setPhrase(''); }}>Отмена</button></div>
        </form> : <button type="button" className={secondary} onClick={() => setAsking(t.id)}><Eye size={14} />Просмотр: {t.login}</button>)}
        {panel(t)}
      </div>
    </details>)}

    {settings && <form className="space-y-2 border-t border-white/10 pt-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { setSettings(await api('keys/settings', sendJson('PATCH', settings))); await load(); setNote('Настройки сохранены.'); }); }}>
      <div className="grid gap-2 text-[12px] sm:grid-cols-2">
        <label>Сколько совпадений из 5–8 нужно без секретного слова<input type="number" min={1} max={4} value={settings.minItems} onChange={(e) => setSettings({ ...settings, minItems: Number(e.target.value) })} className={`${field} mt-1`} /></label>
        <label>Сколько часов ждать отмены<input type="number" min={0} max={160} value={settings.waitHours} onChange={(e) => setSettings({ ...settings, waitHours: Number(e.target.value) })} className={`${field} mt-1`} /></label>
      </div>
      <label className="flex gap-2 text-[12px] leading-snug"><input type="checkbox" className="mt-0.5" checked={settings.mailRecovery} onChange={(e) => setSettings({ ...settings, mailRecovery: e.target.checked })} /><span>Восстановление одним письмом. Код из письма вернёт пользователю и данные. Для этого сервер будет хранить копии ключей и сможет открыть данные без вас: взломавший сервер тоже.</span></label>
      <button className={secondary} disabled={busy}>Сохранить</button>
    </form>}
    {opened && current && createPortal(<Viewer opened={opened} login={current.login ?? current.userName} onClose={close} error={error}>{panel(current)}</Viewer>, document.body)}
  </div>;
}

function Viewer({ opened, login, onClose, error, children }: { opened: Opened; login: string; onClose: (auto?: boolean) => Promise<void>; error: string; children: React.ReactNode }) {
  const [left, setLeft] = useState(() => opened.until - Date.now());
  const [mapId, setMapId] = useState(opened.docs[0]?.id ?? '');
  const [chat, setChat] = useState<{ id: string; messages: ChatMessage[] } | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => { const t = setInterval(() => { const ms = opened.until - Date.now(); setLeft(ms); if (ms <= 0) { clearInterval(t); void onClose(true); } }, 1000); return () => clearInterval(t); }, [opened.until, onClose]);
  const doc = opened.docs.find((d) => d.id === mapId)?.doc ?? null;
  const showChat = async (id: string) => {
    setProblem('');
    try { const { messages } = await api<{ messages: ChatMessage[] }>(`keys/tickets/${opened.ticketId}/chat/${id}`); setChat({ id, messages: messages.map((m) => openMessage(m, opened.dialogKeys.get(id) ?? [])) }); }
    catch (e) { setProblem(e instanceof Error ? e.message : 'Чат не открылся.'); }
  };
  const { cabinet } = opened.data;
  return <div className="fixed inset-0 z-[96] flex flex-col bg-[#0b1420] text-slate-100" role="dialog" aria-modal="true" aria-label={`Просмотр: ${login}`} data-testid="readonly-view" onPointerDown={(e) => e.stopPropagation()}>
    <div className="flex items-center gap-3 bg-amber-400 px-4 py-2 text-[12.5px] font-bold text-slate-950"><Eye size={16} /><span className="flex-1">Только чтение. Ключ введён. Просмотр логируется. Закроется через {Math.max(0, Math.floor(left / 60_000))}:{String(Math.max(0, Math.floor(left / 1000) % 60)).padStart(2, '0')}</span>
      <button type="button" onClick={() => { void onClose(); }} className="flex items-center gap-1 rounded-lg bg-slate-950/15 px-2 py-1"><X size={14} />Закрыть и стереть ключ</button></div>
    <div className="thin-scroll grid flex-1 gap-3 overflow-y-auto p-4 lg:grid-cols-[320px_1fr]">
      <div className="space-y-3">
        <div className={card}><h2 className="text-sm font-bold">Просмотр: {login}</h2><p className={body}>{cabinet.name}. Почта: {cabinet.email ?? 'нет'}. Аккаунт с {at(cabinet.createdAt)}. Карт: {opened.docs.length}, чатов: {opened.chats.length}.</p></div>
        <div className={card}><div className={caption}>Сверка ответов</div>{children}<Problem>{error}</Problem></div>
      </div>
      <div className="min-w-0 space-y-3">
        <div className={card}><div className={`${caption} flex items-center gap-1.5`}><Network size={13} />Карты</div>
          <div className="flex flex-wrap gap-1.5">{opened.docs.map((d) => <button key={d.id} type="button" onClick={() => setMapId(d.id)} className={`rounded-lg px-2.5 py-1.5 text-[12px] ${d.id === mapId ? 'bg-indigo-400/25' : 'bg-white/5'}`}>{d.title}</button>)}{!opened.docs.length && <p className={body}>Карт нет.</p>}</div>
          <p className="text-[11px] text-slate-400">Здесь все карты пользователя: личные, общие и из корзины. Карты, которые он создал без входа в аккаунт, есть только на его устройстве.</p>
          {doc && <div className="thin-scroll max-h-[50vh] overflow-auto"><Tree doc={doc} /></div>}</div>
        <div className={card}><div className={`${caption} flex items-center gap-1.5`}><MessageCircle size={13} />Чаты</div>
          <div className="flex flex-wrap gap-1.5">{opened.chats.map((c) => <button key={c.id} type="button" onClick={() => { void showChat(c.id); }} className={`rounded-lg px-2.5 py-1.5 text-[12px] ${chat?.id === c.id ? 'bg-indigo-400/25' : 'bg-white/5'}`}>{c.emoji} {c.title}</button>)}{!opened.chats.length && <p className={body}>Чатов нет.</p>}</div>
          <Problem>{problem}</Problem>
          {chat && <ul className="thin-scroll max-h-[40vh] space-y-1.5 overflow-auto text-[12px]">{chat.messages.map((m) => <li key={m.id}><span className="text-slate-500">{at(m.createdAt)} </span><b>{m.authorName}: </b><span className="whitespace-pre-wrap break-words">{m.text}</span>{m.attachments.map((a) => <span key={a.id} className="ml-1 text-slate-400">[{a.name}]</span>)}</li>)}</ul>}</div>
      </div>
    </div>
  </div>;
}

function Tree({ doc }: { doc: MindMapDoc }) {
  const seen = new Set<string>();
  const branch = (id: string): React.ReactNode => {
    const n = doc.nodes[id];
    if (!n || seen.has(id)) return null;
    seen.add(id);
    return <li key={id} className="border-l border-white/10 pl-3"><p className="py-0.5 text-[12.5px]">{n.text}</p>
      {n.note && <p className="whitespace-pre-wrap text-[11.5px] text-slate-400">{n.note}</p>}
      {n.tasks?.map((t) => <p key={t.id} className="text-[11.5px] text-slate-300">{t.done ? '☑' : '☐'} {t.text}</p>)}
      {n.attachments?.map((a) => <p key={a.id} className="flex items-center gap-1 text-[11.5px] text-sky-200"><FileText size={11} />{a.name}</p>)}
      {n.children.length > 0 && <ul>{n.children.map(branch)}</ul>}</li>;
  };
  return <ul>{[...new Set([doc.rootId, ...(doc.centers ?? [])])].map(branch)}</ul>;
}
