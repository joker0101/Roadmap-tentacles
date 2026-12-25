/** Промпты, разбор ответов и подготовка текста для ИИ. Чистые функции: сети и браузера здесь нет. */

export const AI_PURPOSES = {
  develop: 'развитие узла', chat: 'вопрос ассистенту', translate: 'перевод', icon: 'подбор иконки',
  summary: 'резюме карты', tasks: 'задачи из текста', describe: 'описание узла',
} as const;
export type AiPurpose = keyof typeof AI_PURPOSES;
export interface AiStatus { enabled: boolean; online: boolean; ready: boolean; model: string; message: string; hint: string }

/** Только свой компьютер или домашняя сеть. Внешний адрес и облачные модели Ollama запрещены. */
export function isLocalTarget(host: string) {
  const name = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (/^\d+(\.\d+){3}$/.test(name)) return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(name);
  if (name.includes(':')) return name === '::1' || /^f[cd]|^fe80/.test(name);
  return !name.includes('.') || /\.(internal|local|localhost|lan|home)$/.test(name);
}
export const isCloudModel = (model: string) => /[:-]cloud$/i.test(model);

/* ---------- промпты ---------- */

export const DEVELOP_PROMPT = 'Ты — помощник промышленного дизайнера и геймдева. Для узла с названием и описанием верни СТРОГО JSON без пояснений: {"tasks":["...","..."],"risks":["..."],"days":N}. 3-5 задач, 1-3 риска, days — оценка в днях.';
export const CHAT_PROMPT = 'Помогаешь планировать проекты в ТЕНТАКЛИ. Отвечай на русском кратко и по делу. Не выдумывай данные пользователя, которых нет в контексте.';
export const SUMMARY_PROMPT = 'Ты помогаешь вести проект. По данным карты напиши на русском краткое резюме: о чём проект, что сделано, что мешает, что делать дальше. До 8 коротких пунктов. Не выдумывай того, чего нет в данных.';
export const TASKS_PROMPT = 'Извлеки из текста конкретные задачи. Верни СТРОГО JSON без пояснений: {"tasks":["...","..."]}. Каждая задача короткая и начинается с глагола. Не добавляй задач, которых нет в тексте.';
export const DESCRIBE_PROMPT = 'Напиши на русском краткое описание узла проекта: 2-4 предложения, что это и какой нужен результат. Верни только описание, без заголовка и пояснений.';

export const LANGS = [
  { id: 'ru', flag: '🇷🇺', label: 'RU', name: 'Русский', to: 'русский' },
  { id: 'en', flag: '🇬🇧', label: 'EN', name: 'English', to: 'английский' },
  { id: 'zh', flag: '🇨🇳', label: 'ZH', name: '中文', to: 'китайский (упрощённый)' },
  { id: 'be', flag: '🇧🇾', label: 'BE', name: 'Беларуская', to: 'белорусский' },
] as const;
export type Lang = (typeof LANGS)[number]['id'];
export const translatePrompt = (lang: Lang) => `Переведи на ${LANGS.find((l) => l.id === lang)!.to}. Верни только перевод, без пояснений.`;
export const iconPrompt = (text: string, list: string[]) => `Подбери один эмодзи/иконку из списка для узла: ${text}. Ответь только эмодзи.\nСписок: ${list.join(' ')}`;

/* ---------- разбор ответов ---------- */

const stripThinking = (raw: string) => raw.replace(/<think>[\s\S]*?(<\/think>|$)/gi, '');
/** Первый JSON-объект в ответе: модель может обернуть его в ```json, добавить пояснение или лишнюю запятую. */
export function looseJson(raw: string): Record<string, unknown> | null {
  const text = stripThinking(raw).replace(/```(?:json)?/gi, '');
  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
    let depth = 0, quoted = false, escaped = false;
    for (let i = start; i < text.length; i += 1) {
      const c = text[i];
      if (quoted) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === '"') quoted = false; continue; }
      if (c === '"') quoted = true;
      else if (c === '{') depth += 1;
      else if (c === '}' && (depth -= 1) === 0) {
        const body = text.slice(start, i + 1);
        for (const candidate of [body, body.replace(/,\s*([}\]])/g, '$1').replace(/[\u0000-\u001f]+/g, ' ')]) {
          try { const value: unknown = JSON.parse(candidate); if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>; } catch { /* следующий вариант */ }
        }
        break;
      }
    }
  }
  return null;
}
const lines = (value: unknown, max: number) => (Array.isArray(value) ? value : typeof value === 'string' ? value.split('\n') : [])
  .map((x: unknown) => (typeof x === 'string' ? x : x && typeof x === 'object' ? String((x as Record<string, unknown>).text ?? (x as Record<string, unknown>).title ?? (x as Record<string, unknown>).name ?? '') : ''))
  .map((x) => x.replace(/^\s*(?:[-*•–]|\d+[.)])\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 500)).filter((x, i, all) => x && all.indexOf(x) === i).slice(0, max);

export interface Develop { tasks: string[]; risks: string[]; days: number | null }
export function parseDevelop(raw: string): Develop | null {
  const data = looseJson(raw);
  if (!data) return null;
  const tasks = lines(data.tasks, 8), risks = lines(data.risks, 5), days = Number.parseFloat(String(data.days ?? '').replace(',', '.'));
  return tasks.length || risks.length ? { tasks, risks, days: Number.isFinite(days) && days > 0 ? Math.min(3650, Math.round(days * 2) / 2) : null } : null;
}
export function parseTasks(raw: string) { const data = looseJson(raw); return data ? lines(data.tasks, 30) : null; }

const bare = (s: string) => s.replace(/\uFE0F/g, '');
/** Берём только то, что есть в галерее: иначе у другого участника значок может не нарисоваться. */
export function parseIcon(raw: string, list: string[]): string | null {
  const text = bare(stripThinking(raw)), found = list.map((id) => ({ id, at: text.indexOf(bare(id)) })).filter((x) => x.at >= 0);
  return found.sort((a, b) => a.at - b.at || b.id.length - a.id.length)[0]?.id ?? null;
}

export function cleanTranslation(raw: string, source: string) {
  let text = stripThinking(raw).trim().replace(/^```\w*\n?|\n?```$/g, '').trim();
  if (!/^["«“]/.test(source.trim())) text = text.replace(/^(["«“])([\s\S]*)(["»”])$/, '$2').trim();
  return text;
}
/** В белорусском нет букв «и», «щ», «ъ». Если они остались или нет «і»/«ў», перевод вышел русским или смешанным. */
export function looksBelarusian(text: string) {
  const letters = text.toLowerCase().match(/[а-яёіў]/g) ?? [];
  if (letters.length < 4) return true;
  if (letters.some((c) => 'ищъ'.includes(c))) return false;
  return letters.length < 24 || letters.some((c) => 'іў'.includes(c)) || /дз|ць|'/.test(text.toLowerCase());
}
/** Переводить нечего: числа, знаки, ссылка, артикул. */
export const nothingToTranslate = (text: string) => !/\p{L}{2,}/u.test(text.replace(/https?:\/\/\S+/g, ''));

/* ---------- карта как контекст ---------- */

const STATUS: Record<string, string> = { none: 'без статуса', todo: 'в планах', in_progress: 'в работе', done: 'сделано', blocked: 'заблокировано' };
interface CtxNode { id: string; text: string; children: string[]; status: string; note?: string; dueAt?: string; tasks?: Array<{ text: string; done: boolean; dueAt?: string }> }
interface CtxMap { title: string; rootId: string; centers?: string[]; nodes: Record<string, CtxNode> }
/** С согласием — тексты узлов, задач и заметок. Без него — только структура, статусы и сроки. */
export function mapContext(map: CtxMap, allowed: boolean, today: string, limit = 24_000) {
  const out: string[] = [], seen = new Set<string>();
  let n = 0;
  const walk = (id: string, depth: number, path: string) => {
    const node = map.nodes[id];
    if (!node || seen.has(id)) return;
    seen.add(id); n += 1;
    const done = (node.tasks ?? []).filter((t) => t.done).length, pad = '  '.repeat(Math.min(depth, 8));
    const facts = [STATUS[node.status] ?? node.status, node.dueAt ? `срок ${node.dueAt}` : '', node.tasks?.length ? `задач сделано ${done} из ${node.tasks.length}` : ''].filter(Boolean).join(', ');
    out.push(`${pad}- ${allowed ? node.text.replace(/\s+/g, ' ') : `Узел ${path}`} [${facts}]`);
    if (allowed) {
      if (node.note) out.push(`${pad}  описание: ${node.note.replace(/\s+/g, ' ').slice(0, 600)}`);
      for (const t of node.tasks ?? []) out.push(`${pad}  * [${t.done ? 'x' : ' '}] ${t.text}${t.dueAt ? ` (срок ${t.dueAt})` : ''}`);
    } else for (const t of node.tasks ?? []) if (t.dueAt) out.push(`${pad}  * задача, ${t.done ? 'сделана' : 'не сделана'}, срок ${t.dueAt}`);
    node.children.forEach((c, i) => walk(c, depth + 1, `${path}.${i + 1}`));
  };
  [map.rootId, ...(map.centers ?? [])].forEach((id, i) => walk(id, 0, String(i + 1)));
  let text = out.join('\n');
  if (text.length > limit) text = `${text.slice(0, limit)}\n… карта показана не полностью`;
  const head = `Сегодня ${today}. Узлов в карте: ${n}.`;
  return allowed ? `${head}\nКарта «${map.title}»:\n${text}` : `${head}\nНазвания и тексты скрыты: пользователь не разрешил их читать. Доступны только структура, статусы и сроки:\n${text}`;
}
