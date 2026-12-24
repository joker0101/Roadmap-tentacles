/** Месячная сетка и список сроков. Чистые функции: общие для выбора даты, календаря, диаграммы и тестов. */
import { dueState, isFinished, today, type DueState } from './deadlines';

export interface DueTask { id: string; done: boolean; dueAt?: string; text?: string }
/** Узел в открытых метаданных: сервер знает статус и даты, но не текст. */
export interface DueNode { status: string; dueAt?: string; text?: string; tasks?: DueTask[] }
export interface DueItem { mapId: string; mapTitle: string; nodeId: string; taskId?: string; text: string | null; dueAt: string; state: DueState }

export const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
export const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MONTHS_OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const longDate = (day: string) => `${Number(day.slice(8))} ${MONTHS_OF[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
/** Сдвиг месяца «ГГГГ-ММ». */
export function shiftMonth(month: string, by: number) {
  const n = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  return `${String(Math.floor(n / 12)).padStart(4, '0')}-${String(n % 12 + 1).padStart(2, '0')}`;
}
export const monthTitle = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
/** Шесть недель с понедельника: высота сетки не прыгает при переключении месяца. */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`, shift = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => addDays(first, i - shift));
}

/** Все сроки карты: узлы и задачи с датой, по порядку. Текст не нужен. */
export function dueItems(map: { id: string; title: string; nodes: Record<string, DueNode> }, day = today()): DueItem[] {
  const out: DueItem[] = [];
  for (const [nodeId, n] of Object.entries(map.nodes)) {
    const base = { mapId: map.id, mapTitle: map.title, nodeId };
    if (isDate(n.dueAt)) out.push({ ...base, text: n.text ?? null, dueAt: n.dueAt, state: dueState(n, day)! });
    for (const t of n.tasks ?? []) if (isDate(t.dueAt)) out.push({ ...base, taskId: t.id, text: t.text ?? null, dueAt: t.dueAt, state: t.done || isFinished(n) ? 'done' : dueState({ status: 'none', dueAt: t.dueAt }, day)! });
  }
  return out.sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.nodeId.localeCompare(b.nodeId));
}
/** Есть ли у узла свой срок или срок задачи в нужном состоянии. */
export const nodeHasDue = (n: DueNode, state: string, day = today()) => dueItems({ id: '', title: '', nodes: { n } }, day).some((i) => i.state === state);

/* ---------- диаграмма сроков ---------- */
export interface GanttBar { nodeId: string; text: string; start: string; end: string; state: DueState; status: string }
export interface GanttGroup { id: string; text: string; bars: GanttBar[] }
interface GanttNode extends DueNode { id: string; children: string[]; text: string }
/**
 * Полосы по веткам. Узел, внутри которого есть сроки, охватывает их. Даты начала у узла нет, поэтому полоса начинается на следующий день после предыдущего срока той же ветки,
 * а первая в ветке — за неделю до своего срока. Срок узла без даты берётся по самой поздней задаче.
 */
export function ganttGroups(map: { rootId: string; centers?: string[]; nodes: Record<string, GanttNode> }, day = today()): GanttGroup[] {
  const groups: GanttGroup[] = [], seen = new Set<string>();
  const add = (id: string, own: GanttNode[]) => {
    const dated = own.map((n) => ({ n, end: isDate(n.dueAt) ? n.dueAt : (n.tasks ?? []).map((t) => t.dueAt).filter(isDate).sort().at(-1) })).filter((x): x is { n: GanttNode; end: string } => Boolean(x.end)).sort((a, b) => a.end.localeCompare(b.end));
    const ends = new Set(dated.map((x) => x.n.id)), starts = new Map<string, string>();
    const below = (n: GanttNode): string[] => n.children.flatMap((c) => (map.nodes[c] ? [...(ends.has(c) ? [c] : []), ...below(map.nodes[c])] : []));
    const inner = new Map(dated.map(({ n }) => [n.id, below(n)]));
    let prev = '';
    for (const { n, end } of dated) if (!inner.get(n.id)!.length) { starts.set(n.id, prev ? (addDays(prev, 1) > end ? end : addDays(prev, 1)) : addDays(end, -6)); prev = end; }
    // Узел с датами внутри охватывает своих детей.
    for (const { n, end } of dated) if (inner.get(n.id)!.length) starts.set(n.id, [end, ...inner.get(n.id)!.map((c) => starts.get(c)).filter((v): v is string => Boolean(v))].sort()[0]);
    const bars = dated.map(({ n, end }) => ({ nodeId: n.id, text: n.text, start: starts.get(n.id)!, end, status: n.status, state: dueState({ ...n, dueAt: end }, day)! }))
      .sort((a, b) => a.start.localeCompare(b.start) || inner.get(b.nodeId)!.length - inner.get(a.nodeId)!.length || a.end.localeCompare(b.end));
    if (bars.length) groups.push({ id, text: map.nodes[id].text, bars });
  };
  for (const center of [map.rootId, ...(map.centers ?? [])]) {
    const root = map.nodes[center]; if (!root) continue;
    add(center, [root]);
    for (const branch of root.children) {
      const own: GanttNode[] = [];
      const walk = (id: string) => { const n = map.nodes[id]; if (!n || seen.has(id)) return; seen.add(id); own.push(n); n.children.forEach(walk); };
      walk(branch); if (map.nodes[branch]) add(branch, own);
    }
  }
  return groups;
}
