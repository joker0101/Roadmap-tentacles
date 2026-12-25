/** Промпты, разбор ответов и подготовка текста для ИИ. Чистые функции: сети и браузера здесь нет. */

export const AI_PURPOSES = {
  develop: 'развитие узла', chat: 'вопрос ассистенту', translate: 'перевод', icon: 'подбор иконки',
  summary: 'резюме карты', tasks: 'задачи из текста', describe: 'описание узла',
  nodes: 'отдельные узлы', project: 'проект с ИИ', decompose: 'авто-декомпозиция', gdd: 'GDD',
  brainstorm: 'мозговой штурм', protocol: 'протокол встречи', names: 'подбор названия',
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

/* ---------- 8.08: узлы, дерево, GDD, протокол, штурм и названия ---------- */

export const GDD_SECTIONS = ['Жанр', 'Сеттинг', 'Механики', 'Персонажи', 'Уровни', 'Монетизация', 'Технический стек'] as const;
export const NODES_PROMPT = 'Ты помогаешь планировать проект. Для узла создай 4-6 ДОЧЕРНИХ узлов: каждый — отдельный этап или направление. В каждом 2-4 конкретные задачи, начинающиеся с глагола. Предложи логические связи между узлами (from и to — названия узлов). Верни СТРОГО JSON без пояснений: {"nodes":[{"text":"...","tasks":["..."]}],"links":[{"from":"...","to":"..."}]}';
export const PROJECT_PROMPT = 'Ты — помощник по планированию проектов. На основе описания создай полную структуру карты: центральный узел, 4-8 дочерних узлов (ветки), в каждом 2-5 задач, связи между узлами, иконки (эмодзи), примерные сроки. Верни JSON: {"nodes":[{"id":"...","text":"...","icon":"...","children":["..."],"tasks":[{"text":"...","days":N}]}],"links":[{"from":"...","to":"..."}]}. Первый узел в списке — центральный; дочерние узлы перечисляются в children по id. Только JSON, без пояснений.';
export const DECOMPOSE_PROMPT = 'Разбей задачу на дерево подзадач: 3-4 подзадачи верхнего уровня, у некоторых 1-2 вложенные. Если подзадача должна идти после другой, укажи в depends название той подзадачи. Верни JSON: {"subtasks":[{"text":"...","children":[{"text":"...","depends":["..."]}]}]}. Только JSON.';
export const GDD_PROMPT = `Ты — геймдизайнер. По описанию игры составь GDD: ровно 7 разделов с названиями ${GDD_SECTIONS.join(', ')}. В каждом 2-4 задачи для разработки. Верни JSON: {"sections":[{"title":"Жанр","tasks":["..."]}]}. Только JSON.`;
export const BRAINSTORM_PROMPT = 'Сгенерируй 10-15 идей по теме. Идеи короткие и конкретные, без нумерации. Верни JSON: {"ideas":["...","..."]}. Только JSON.';
export const PROTOCOL_PROMPT = 'Из текста встречи извлеки: участников, решения, задачи с дедлайнами. Верни JSON: {"participants":["..."],"decisions":["..."],"tasks":[{"text":"...","assignee":"...","days":N}]}. Если ответственный не назван, assignee — пустая строка. days — сколько дней до срока. Только JSON.';
export const NAMES_PROMPT = 'Предложи 10 вариантов названия. Короткие (до 6 слов), разные по смыслу, без кавычек. Верни JSON: {"names":["...","..."]}. Только JSON.';

/** Элемент предложенного дерева. id нужен для связей и правки в превью. */
export interface Item { id: string; text: string; icon?: string; note?: string; days: number | null; tasks: Array<{ text: string; days: number | null }>; children: Item[] }
export interface Graph { roots: Item[]; links: Array<{ from: string; to: string }> }

const one = (v: unknown) => (typeof v === 'string' ? v : v && typeof v === 'object' ? String((v as Record<string, unknown>).text ?? (v as Record<string, unknown>).title ?? (v as Record<string, unknown>).name ?? '') : '');
const title = (v: unknown, max = 200) => one(v).replace(/^\s*(?:[-*•–]|\d+[.)])\s*/, '').replace(/\s+/g, ' ').trim().slice(0, max);
const days = (v: unknown) => { const n = Number.parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? Math.min(3650, Math.round(n)) : null; };
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
function taskList(v: unknown) {
  return arr(v).map((t) => ({ text: title(t, 300), days: days(obj(t).days) })).filter((t) => t.text).slice(0, 12);
}
/** Собирает дерево: id выдаются по порядку, повторные названия отбрасываются. */
function makeItem(seq: { n: number }, text: string, extra: Partial<Item> = {}): Item {
  seq.n += 1;
  return { id: `i${seq.n}`, text, days: null, tasks: [], children: [], ...extra };
}

export function parseNodes(raw: string): Graph | null {
  const data = looseJson(raw);
  if (!data) return null;
  const seq = { n: 0 }, byText = new Map<string, string>(), roots: Item[] = [];
  for (const n of arr(data.nodes)) {
    const text = title(n); if (!text || byText.has(text.toLowerCase())) continue;
    const item = makeItem(seq, text, { tasks: taskList(obj(n).tasks).map((t) => ({ text: t.text, days: null })) });
    byText.set(text.toLowerCase(), item.id); roots.push(item);
  }
  if (!roots.length) return null;
  return { roots: roots.slice(0, 8), links: linksBy(data, byText) };
}
function linksBy(data: Record<string, unknown>, byText: Map<string, string>, keyOf: (v: unknown) => string = (v) => title(v).toLowerCase()) {
  const out: Array<{ from: string; to: string }> = [], seen = new Set<string>();
  for (const l of arr(data.links)) {
    const from = byText.get(keyOf(obj(l).from)), to = byText.get(keyOf(obj(l).to));
    if (!from || !to || from === to || seen.has(`${from}>${to}`)) continue;
    seen.add(`${from}>${to}`); out.push({ from, to });
  }
  return out.slice(0, 20);
}

export function parseProject(raw: string): Graph | null {
  const data = looseJson(raw);
  const list = arr(data?.nodes).map(obj);
  if (!data || list.length < 2) return null;
  const seq = { n: 0 }, byRef = new Map<string, Item>(), refs = new Set<string>();
  for (const n of list) {
    const ref = String(n.id ?? n.text ?? '').trim(), text = title(n) || 'Без названия';
    if (ref) byRef.set(ref, makeItem(seq, text, { icon: typeof n.icon === 'string' ? n.icon.slice(0, 8) : undefined, tasks: taskList(n.tasks).map((t) => ({ text: t.text, days: t.days })) }));
  }
  const center = list[0], centerRef = String(center.id ?? center.text ?? '').trim();
  const top = byRef.get(centerRef) ?? makeItem(seq, title(center) || 'Проект');
  const placed = new Set<string>([centerRef]);
  const attach = (ref: string, owner: Item, depth: number) => {
    const n = list.find((x) => String(x.id ?? x.text ?? '').trim() === ref);
    if (!n || depth > 3) return;
    for (const c of arr(n.children).map((x) => String(x).trim())) {
      const child = byRef.get(c);
      if (!child || placed.has(c) || owner.children.length >= 8) continue;
      placed.add(c); owner.children.push(child); refs.add(c); attach(c, child, depth + 1);
    }
  };
  attach(centerRef, top, 0);
  // Узлы, на которые никто не сослался, становятся ветками центра.
  for (const n of list) { const ref = String(n.id ?? n.text ?? '').trim(); if (ref && !placed.has(ref) && byRef.has(ref) && top.children.length < 8) { placed.add(ref); top.children.push(byRef.get(ref)!); } }
  if (!top.children.length) return null;
  const idOf = new Map<string, string>();
  for (const [ref, item] of byRef) idOf.set(ref, item.id);
  const links = arr(data.links).map((l) => ({ from: idOf.get(String(obj(l).from).trim()), to: idOf.get(String(obj(l).to).trim()) }))
    .filter((l): l is { from: string; to: string } => Boolean(l.from && l.to && l.from !== l.to)).slice(0, 20);
  return { roots: [top], links };
}

export function parseDecompose(raw: string): Graph | null {
  const data = looseJson(raw);
  if (!data) return null;
  const seq = { n: 0 }, byText = new Map<string, string>(), roots: Item[] = [], deps: Array<{ from: string; to: string }> = [];
  const build = (list: unknown[], depth: number): Item[] => {
    const out: Item[] = [];
    for (const x of list) {
      const text = title(x); if (!text || byText.has(text.toLowerCase()) || out.length >= 6) continue;
      const item = makeItem(seq, text); byText.set(text.toLowerCase(), item.id);
      if (depth < 2) item.children = build(arr(obj(x).children), depth + 1);
      out.push(item);
      for (const d of arr(obj(x).depends).map((v) => title(v).toLowerCase())) deps.push({ from: d, to: item.id });
    }
    return out;
  };
  roots.push(...build(arr(data.subtasks), 0).slice(0, 6));
  if (!roots.length) return null;
  const links = deps.map((d) => ({ from: byText.get(d.from) ?? '', to: d.to })).filter((l) => l.from && l.from !== l.to);
  return { roots, links: links.slice(0, 20) };
}

export function parseGdd(raw: string): Graph | null {
  const data = looseJson(raw);
  if (!data) return null;
  const sections = arr(data.sections).map(obj);
  if (!sections.length) return null;
  const seq = { n: 0 };
  const roots = GDD_SECTIONS.map((name) => {
    const hit = sections.find((s) => title(s.title ?? s.name ?? '').toLowerCase().includes(name.toLowerCase().split(' ')[0]));
    const tasks = hit ? taskList(hit.tasks) : [];
    return makeItem(seq, name, { tasks: tasks.length ? tasks.map((t) => ({ text: t.text, days: null })) : [{ text: 'Уточнить раздел', days: null }] });
  });
  return { roots, links: [] };
}

export interface Protocol { participants: string[]; decisions: string[]; tasks: Array<{ text: string; assignee: string; days: number | null }> }
export function parseProtocol(raw: string): Protocol | null {
  const data = looseJson(raw);
  if (!data) return null;
  const tasks = arr(data.tasks).map((t) => ({ text: title(t, 300), assignee: title(obj(t).assignee, 80), days: days(obj(t).days) })).filter((t) => t.text).slice(0, 30);
  const participants = lines(data.participants, 20), decisions = lines(data.decisions, 20);
  return participants.length || decisions.length || tasks.length ? { participants, decisions, tasks } : null;
}

export function parseIdeas(raw: string): string[] | null {
  const data = looseJson(raw);
  const ideas = data ? lines(data.ideas, 15) : [];
  return ideas.length >= 5 ? ideas : null;
}
export function parseNames(raw: string): string[] | null {
  const data = looseJson(raw);
  const names = data ? lines(data.names, 10).map((x) => x.replace(/^[«"“]|[»"”]$/g, '')) : [];
  return names.length >= 3 ? names : null;
}
