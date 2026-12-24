/** Сроки и прогресс узла. Чистые функции: общие для карты, панели сроков и тестов. */
interface TaskNode { status: string; dueAt?: string; tasks?: { done: boolean }[] }

export const SOON_DAYS = 3;
export type DueState = 'overdue' | 'soon' | 'later' | 'done';

/** Сегодня по часам пользователя, ГГГГ-ММ-ДД. */
export function today(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
export function ownTasks(node: TaskNode) {
  return { done: node.tasks?.filter((t) => t.done).length ?? 0, total: node.tasks?.length ?? 0 };
}
/** Узел закрыт, если стоит статус «готово» или отмечены все его задачи. */
export function isFinished(node: TaskNode) {
  const { done, total } = ownTasks(node);
  return node.status === 'done' || (total > 0 && done === total);
}
export function dueState(node: TaskNode, day = today()): DueState | null {
  if (!node.dueAt) return null;
  if (isFinished(node)) return 'done';
  const left = daysBetween(day, node.dueAt);
  return left < 0 ? 'overdue' : left <= SOON_DAYS ? 'soon' : 'later';
}
export function dueText(dueAt: string, day = today()) {
  const left = daysBetween(day, dueAt);
  if (left === 0) return 'сегодня';
  if (left === 1) return 'завтра';
  if (left === -1) return 'вчера';
  const [y, m, d] = dueAt.split('-');
  return y === day.slice(0, 4) ? `${d}.${m}` : `${d}.${m}.${y.slice(2)}`;
}
/** Просроченные сверху, затем по возрастанию даты, закрытые в конце. */
export function byDeadline<T extends TaskNode>(nodes: T[], day = today()): T[] {
  return nodes.filter((n) => n.dueAt).sort((a, b) => Number(dueState(a, day) === 'done') - Number(dueState(b, day) === 'done') || a.dueAt!.localeCompare(b.dueAt!));
}
