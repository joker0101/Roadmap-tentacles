import { and, asc, count, eq, gt, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { comments, devices, members, profiles, projects } from '@/db/schema';
import { isSealed } from '../crypto/envelope';
import type { NodeComment, Profile, Role } from '../protocol';
import { decryptEmail } from './accounts';
import { ApiError } from './http';
import { enqueueMail } from './mail-queue';
import { esc, renderMail } from './mail-templates';
import { addNotice } from './notices';
import { pushMention } from './push';
import { publish } from './realtime';
import { logSecurity } from './security';
import { publicUrl } from './system';

const view = (r: typeof comments.$inferSelect): NodeComment => ({ id: r.id, nodeId: r.nodeId, authorId: r.authorId, authorName: r.authorName, parentId: r.parentId, text: r.text, createdAt: r.createdAt.toISOString() });

export async function listComments(projectId: string, nodeId: string) {
  return (await db.select().from(comments).where(and(eq(comments.projectId, projectId), eq(comments.nodeId, nodeId))).orderBy(asc(comments.createdAt)).limit(500)).map(view);
}
export async function commentCounts(projectId: string) {
  const rows = await db.select({ nodeId: comments.nodeId, n: count() }).from(comments).where(eq(comments.projectId, projectId)).groupBy(comments.nodeId);
  return Object.fromEntries(rows.map((r) => [r.nodeId, r.n]));
}

/** Сервер не читает текст: кого упомянули, сообщает клиент (id участников этой карты). */
export async function addComment(projectId: string, actor: Profile, body: { nodeId: string; text: string; parentId?: string | null; mentions: string[] }) {
  const [project] = await db.select({ document: projects.document, keyVersion: projects.keyVersion }).from(projects).where(eq(projects.id, projectId));
  if (!project?.document.nodes[body.nodeId]) throw new ApiError(404, 'Узел не найден: возможно, его удалили.');
  if (project.keyVersion > 0 ? !isSealed(body.text) : body.text.length > 4000) throw new ApiError(400, 'Комментарий должен быть зашифрован и не длиннее 4000 символов.');
  if (body.parentId) {
    const [parent] = await db.select({ id: comments.id }).from(comments).where(and(eq(comments.id, body.parentId), eq(comments.projectId, projectId), eq(comments.nodeId, body.nodeId)));
    if (!parent) throw new ApiError(404, 'Комментарий, на который вы отвечаете, удалён.');
  }
  const [total] = await db.select({ n: count() }).from(comments).where(and(eq(comments.projectId, projectId), eq(comments.nodeId, body.nodeId)));
  if (total.n >= 500) throw new ApiError(409, 'У узла уже 500 комментариев. Удалите ненужные.');
  const [row] = await db.insert(comments).values({ projectId, nodeId: body.nodeId, authorId: actor.id, authorName: actor.name, parentId: body.parentId ?? null, text: body.text }).returning();
  await publish(projectId, { comments: body.nodeId });
  void notify(projectId, actor, body.mentions).catch((e: unknown) => console.error('Comment mention failed:', e));
  return view(row);
}

export async function deleteComment(projectId: string, actor: Profile, role: Role, commentId: string) {
  const [row] = await db.select().from(comments).where(and(eq(comments.id, commentId), eq(comments.projectId, projectId)));
  if (!row) throw new ApiError(404, 'Комментарий не найден.');
  if (row.authorId !== actor.id && role !== 'owner') throw new ApiError(403, 'Можно удалить только свой комментарий.');
  await db.delete(comments).where(eq(comments.id, commentId));
  await publish(projectId, { comments: row.nodeId });
  await logSecurity({ type: 'comment_deleted', profileId: actor.id, detail: `удалён комментарий ${row.authorId === actor.id ? '(свой)' : `участника ${row.authorName}`}` });
  return { ok: true };
}

const cooldown = new Map<string, number>();
async function notify(projectId: string, actor: Profile, mentions: string[]) {
  const ids = [...new Set(mentions)].filter((id) => id !== actor.id).slice(0, 10);
  if (!ids.length) return;
  const people = await db.select({ id: profiles.id, name: profiles.name, emailEnc: profiles.emailEnc, emailNotify: profiles.emailNotify }).from(members)
    .innerJoin(profiles, eq(profiles.id, members.profileId)).where(and(eq(members.projectId, projectId), inArray(profiles.id, ids)));
  // Push уходит без содержимого. Кто и где упомянул, человек видит уже в программе.
  void pushMention(people.map((p) => p.id)).catch((e: unknown) => console.error('Push failed:', e instanceof Error ? e.message : e));
  await Promise.all(people.map((p) => addNotice(p.id, 'mention', 'Вас упомянули в комментарии', `${actor.name} упоминает вас. Откройте карту, чтобы прочитать.`, projectId)));
  const online = new Set((await db.select({ id: devices.profileId }).from(devices).where(and(inArray(devices.profileId, ids), gt(devices.lastSeenAt, new Date(Date.now() - 120_000))))).map((r) => r.id));
  const url = await publicUrl().catch(() => null);
  for (const p of people) {
    const key = `${projectId}:${p.id}`, address = decryptEmail(p.emailEnc);
    if (!address || !p.emailNotify || online.has(p.id) || Date.now() - (cooldown.get(key) ?? 0) < 600_000) continue;
    cooldown.set(key, Date.now());
    const mail = await renderMail({
      subject: `ТЕНТАКЛИ: ${actor.name} упоминает вас в комментарии`, heading: 'Вас упомянули в комментарии',
      body: `<p style="margin:0 0 10px;">Здравствуйте, <b>${esc(p.name)}</b>! <b>${esc(actor.name)}</b> упоминает вас в комментарии к узлу карты.</p><p style="margin:0;">Текст зашифрован, поэтому в письме его нет. Откройте карту, чтобы прочитать.</p>`,
      ctaLabel: url ? 'Открыть ТЕНТАКЛИ' : undefined, ctaUrl: url ?? undefined, note: 'Отключить такие письма можно в личном кабинете.',
    });
    await enqueueMail('commentMention', address, mail.subject, mail.html, mail.text, { profileId: p.id });
  }
}
