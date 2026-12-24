/**
 * Опросник «Не могу войти» (8.05). Чистые функции: порог, сроки и нечёткая сверка ответов.
 * Сверка вопросов 5–8 выполняется в браузере владельца: сервер ответов не читает.
 */

export const DESK_CONSENT_VERSION = 2;
export const DESK_CONSENT_TEXT = 'Я согласен, что владелец сервера расшифрует и просмотрит мои данные для восстановления доступа';
export const DESK_TTL_MS = 7 * 24 * 3600_000;
export const CODE_TTL_MS = 3600_000;
export const VIEW_TTL_MS = 15 * 60_000;

export const DATA_ITEMS = ['map', 'task', 'node', 'file'] as const;
export const CHECK_ITEMS = ['login', 'email', 'word', ...DATA_ITEMS] as const;
export type DataItem = (typeof DATA_ITEMS)[number];
export type CheckItem = (typeof CHECK_ITEMS)[number];
export const ITEM_LABEL: Record<CheckItem, string> = { login: 'Логин', email: 'Потерянная почта', word: 'Секретное слово', map: 'Название карты', task: 'Задача', node: 'Узел', file: 'Вложение' };

export type DeskStatus = 'review' | 'code_sent' | 'resolved' | 'cancelled' | 'rejected' | 'expired';
export interface DeskPolicy { minItems: number; waitHours: number }
export const DEFAULT_POLICY: DeskPolicy = { minItems: 2, waitHours: 48 };

export interface DeskTicket {
  status: string; expiresAt: number; consentAt: number | null; waitUntil: number | null; waitSkippedAt: number | null;
  /** Слово сверяет сервер по хэшу: отметить его вручную нельзя. */
  wordOk: boolean; checks: Partial<Record<CheckItem, boolean>>;
}

export const isOpen = (t: DeskTicket, now: number) => (t.status === 'review' || t.status === 'code_sent') && now < t.expiresAt;
export const liveStatus = (t: DeskTicket, now: number): DeskStatus =>
  t.status === 'resolved' || t.status === 'cancelled' || t.status === 'rejected' ? t.status : isOpen(t, now) ? (t.status as DeskStatus) : 'expired';

/** Порог: логин + согласие + (секретное слово ИЛИ не меньше minItems совпадений из вопросов 5–8). */
export function threshold(t: DeskTicket, policy: DeskPolicy) {
  const matched = DATA_ITEMS.filter((k) => t.checks[k] === true).length;
  const word = t.wordOk && t.checks.word === true;
  return { ok: t.checks.login === true && t.consentAt !== null && (word || matched >= policy.minItems), matched, word };
}

export function canRestore(t: DeskTicket, policy: DeskPolicy, now: number): { ok: true } | { ok: false; reason: string } {
  if (!isOpen(t, now)) return { ok: false, reason: 'Запрос закрыт или его срок истёк.' };
  if (t.consentAt === null) return { ok: false, reason: 'Нет согласия пользователя.' };
  if (!threshold(t, policy).ok) return { ok: false, reason: `Не хватает подтверждений: нужен логин и секретное слово либо ${policy.minItems} совпадения из вопросов 5–8.` };
  if (t.waitSkippedAt === null && (t.waitUntil === null || now < t.waitUntil)) return { ok: false, reason: 'Период ожидания ещё не истёк.' };
  return { ok: true };
}
/** Смотреть данные можно только по открытому запросу с согласием. */
export const canView = (t: DeskTicket, now: number) => isOpen(t, now) && t.consentAt !== null;

/* ---------- нечёткая сверка ---------- */

const clean = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
const near = (a: string, b: string) => (a === b ? 1 : 1 - distance(a, b) / Math.max(a.length, b.length));

/** 0…1. Терпит регистр, «ё», знаки, порядок слов и опечатки. */
export function similarity(answer: string, value: string): number {
  const a = clean(answer).slice(0, 200), b = clean(value).slice(0, 400);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const whole = near(a, b.slice(0, 200));
  const words = a.split(' ').filter((w) => w.length > 2), have = b.split(' ');
  if (!words.length) return whole;
  const hits = words.filter((w) => have.some((h) => near(w, h) >= 0.7)).length / words.length;
  // Одно короткое общее слово («план») ничего не доказывает.
  return Math.max(whole, words.join('').length >= 5 ? hits * 0.95 : hits * 0.6);
}
export const MATCH_AT = 0.7;
export function bestMatch(answer: string, values: string[]): { value: string; score: number; ok: boolean } | null {
  let best: { value: string; score: number } | null = null;
  for (const value of values) { const score = similarity(answer, value); if (!best || score > best.score) best = { value, score }; }
  return best && { ...best, ok: best.score >= MATCH_AT };
}

/** Секретное слово сравниваем без учёта регистра, «ё» и лишних пробелов: одинаково на сервере и в браузере. */
export const normalizeWord = (value: string) => value.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');

/** Данные пользователя, с которыми сверяются ответы 5–8. Собираются в браузере владельца после ввода ключа. */
export interface DeskData { map: string[]; task: string[]; node: string[]; file: string[] }
type LooseDoc = { title: string; nodes: Record<string, { text: string; status?: string; tasks?: { text: string }[]; attachments?: { name: string; mime: string }[] }> };
export function collectDeskData(docs: LooseDoc[]): DeskData {
  const nodes = docs.flatMap((d) => Object.values(d.nodes)), files = nodes.flatMap((n) => n.attachments ?? []);
  const text = nodes.map((n) => n.text).filter(Boolean);
  return { map: docs.map((d) => d.title), task: [...nodes.flatMap((n) => (n.tasks ?? []).map((t) => t.text)), ...text], node: text, file: files.flatMap((f) => [f.name, f.name.split('.').pop() ?? '', f.mime]).filter(Boolean) };
}
/** Подсказка владельцу: что похоже на ответ. Галочки он ставит сам. */
export function autoCheck(answers: Partial<Record<DataItem, string>>, data: DeskData) {
  return Object.fromEntries(DATA_ITEMS.map((k) => [k, answers[k]?.trim() ? bestMatch(answers[k]!, data[k]) : null])) as Record<DataItem, ReturnType<typeof bestMatch>>;
}
