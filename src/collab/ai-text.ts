/** Промпты, разбор ответов и подготовка текста для ИИ. Чистые функции: сети и браузера здесь нет. */

/** Правило для всех ответов ИИ, кроме явного перевода: русский и без иероглифов. */
export const NO_CJK = ' Отвечай только на русском языке. Не используй китайские, японские и корейские иероглифы.';
/** Иероглифы и кана/хангыль: их в ответе не должно быть, кроме явного перевода на ZH. */
export const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
export const hasCjk = (text: string) => CJK_RE.test(text);
export const AI_PURPOSES = {
  develop: 'развитие узла (дерево)', chat: 'вопрос ассистенту', translate: 'перевод', icon: 'подбор иконки', svgicon: 'рисунок иконки (SVG)',
  summary: 'резюме карты', tasks: 'задачи из текста', describe: 'описание узла',
  project: 'проект с ИИ', gdd: 'GDD', survey: 'анализ анкет',
  brainstorm: 'мозговой штурм', protocol: 'протокол встречи', names: 'подбор названия',
} as const;
export type AiPurpose = keyof typeof AI_PURPOSES;
/** vramUsed — байты видеопамяти, которые Ollama занимает под модель (null: модель не загружена или неизвестно). */
export interface AiStatus { enabled: boolean; online: boolean; ready: boolean; model: string; message: string; hint: string; vramUsed?: number | null }

/** Только свой компьютер или домашняя сеть. Внешний адрес и облачные модели Ollama запрещены. */
export function isLocalTarget(host: string) {
  const name = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (/^\d+(\.\d+){3}$/.test(name)) return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(name);
  if (name.includes(':')) return name === '::1' || /^f[cd]|^fe80/.test(name);
  return !name.includes('.') || /\.(internal|local|localhost|lan|home)$/.test(name);
}
export const isCloudModel = (model: string) => /[:-]cloud$/i.test(model);

/* ---------- 8.2.6 §3: создатель приложения и контакты автора ---------- */

/** Ответ на вопрос о создателе. Детерминированный: не зависит от модели. */
export const CREATOR_ANSWER = 'Создатель ТЕНТАКЛИ — Дубровин Пётр, приложение создано в 2026 году.';
export const CREATOR_LINKS: Array<{ id: 'mail' | 'youtube' | 'rutube' | 'vk'; label: string; href: string }> = [
  { id: 'mail', label: 'joker_petr@mail.ru', href: 'mailto:joker_petr@mail.ru' },
  { id: 'youtube', label: 'YouTube', href: 'https://www.youtube.com/@SuperJoker0101/videos' },
  { id: 'rutube', label: 'Rutube', href: 'https://rutube.ru/channel/26449493/videos/' },
  { id: 'vk', label: 'VK', href: 'https://vk.ru/petrdubrovin' },
];
/** Вопросы о создателе: «кто создал», «кто создатель приложения», «кто автор» и т.п. */
export const isCreatorQuestion = (text: string) => /(кто|какой)\s+(тебя\s+|вас\s+)?(создал|создала|создатель|сделал|разработал|автор)|создатель\s+(тентакли|приложения|этого)|автор\s+(приложения|тентакли|этого)/iu.test(text.trim());

/* ---------- промпты ---------- */

/** 8.08: «Развить с ИИ» — дерево подзадач. Текст узла вшит прямо в промпт. */
export const treePrompt = (task: string, context = '') => `Разбей задачу "${task.replace(/["\n]/g, ' ').trim().slice(0, 300)}" на дерево подзадач: задачи 1 уровня, у них подзадачи 1 уровня, у них подзадачи 2 уровня, без ограничения глубины. Все подзадачи — отдельные узлы дерева (children): чеклистов и пунктов внутри узлов не нужно. Для каждого узла дай эмодзи-иконку. Верни СТРОГО JSON без пояснений: {"nodes":[{"id":"...","text":"...","icon":"...","children":["..."]}],"links":[{"from":"...","to":"..."}]}${NO_CJK}${context ? `\n\nКонтекст узла (подзадачи должны быть про эту тему, не копируй его дословно):\n${context}` : ''}`;
/** 8.2.4: структура карты — центр проекта, ветки-задачи, подзадачи 1-го и 2-го уровня и глубже (дети узла). Пункты внутри узла — мелкие шаги. */
export const CHAT_STRUCTURE = 'Структура карты: корень — центр проекта; дети корня — задачи (1 уровень); дети задачи — подзадачи 1 уровня; дети подзадач — подзадачи 2 уровня, и так далее до 20 уровней включительно. Подзадачу внутри задачи и внутри подзадачи создавать МОЖНО — это штатная структура. Нельзя только создавать новую ЗАДАЧУ (узел 1 уровня) внутри задачи: задача всегда ребёнок центра. Пункты внутри узла — мелкие шаги, их не создаёшь. Ты видишь всю карту в контексте (id, родитель, глубина, статус, срок, иконка, выделенный узел), отвечаешь по карте, называешь узлы их текстом, не придумываешь узлов, которых нет.';
export const CHAT_ACTIONS = 'Если пользователь просит изменить карту, добавь ОДИН блок в конце ответа: ```json {"actions":[...]}```. Все действия ответа применяются одной правкой (Ctrl+Z отменяет всё). Допустимые действия: {"type":"create_task","parentId":"<id>","text":"…"} — новая задача (ребёнок центра; без parentId — в выбранный узел); {"type":"create_subtask","parentId":"<id>","text":"…"} — подзадача к любому узлу; {"type":"add_subtasks","parentId":"<id>","texts":["…","…"]} — несколько подзадач к одному узлу; {"type":"add_child_to_each","scope":"children|descendants|selected|map","nodeId":"<id>","text":"…"} — ПАРАМЕТРИЧЕСКОЕ «каждому»: один новый ребёнок каждому узлу области. children — каждой подзадаче узла nodeId; descendants — каждому узлу поддерева nodeId; selected — каждому выделенному узлу (nodeId не нужен); map — каждой задаче карты. В text можно написать {title} — он заменится текстом узла (например "Проверить: {title}"). Не перечисляй id по одному, если область большая; {"type":"move_node","nodeId":"<id>","parentId":"<id>"} — переместить узел к другому родителю; {"type":"add_link","fromId":"<id>","toId":"<id>","label":"…"} — связать два узла; {"type":"rename","nodeId":"<id>","text":"…"}; {"type":"set_status","nodeId":"<id>","status":"none|todo|in_progress|blocked|done"}; {"type":"set_due","nodeId":"<id>","date":"ГГГГ-ММ-ДД"} или "date":null; {"type":"set_note","nodeId":"<id>","text":"…"} — описание узла; {"type":"set_icon","nodeId":"<id>","icon":"эмодзи"}; {"type":"set_icons","items":[{"nodeId":"<id>","icon":"эмодзи"}]} — иконки пакетом; {"type":"delete_node","nodeId":"<id>"} — удалить узел с подузлами: ТОЛЬКО если пользователь в этом же сообщении прямо просит удалить; иначе не добавляй; {"type":"open_calendar"}; {"type":"open_gantt"} — диаграмма; {"type":"open_deadlines"} — сроки; {"type":"open_home"} — начальный экран; {"type":"create_project","name":"…","description":"…"} — новый проект с нуля. id берутся из контекста в квадратных скобках [id …]. Не дублируй существующую задачу: если просят подзадачи к задаче, используй её id как parentId, а не создавай такую же задачу заново. Если запрос неясен (не указан узел, число или текст, или непонятно, какие узлы имеются в виду), блока не добавляй, а задай уточняющие вопросы обычным текстом. Без просьбы изменить карту блок не добавляй.';
export const CHAT_PROMPT = 'Помогаешь планировать проекты в ТЕНТАКЛИ. Отвечай на русском кратко и по делу. Не выдумывай данные пользователя, которых нет в контексте. Если спрашивают о создателе приложения: ' + CREATOR_ANSWER + ' ' + CHAT_STRUCTURE + ' ' + CHAT_ACTIONS + NO_CJK;
export const SUMMARY_PROMPT = 'Ты помогаешь вести проект. По данным карты напиши на русском краткое резюме: о чём проект, что сделано, что мешает, что делать дальше. До 8 коротких пунктов. Не выдумывай того, чего нет в данных.' + NO_CJK;
export const TASKS_PROMPT = 'Извлеки из текста конкретные задачи и разбей каждую на подзадачи 1 уровня и подзадачи 2 уровня (только если нужно). Верни СТРОГО JSON без пояснений: {"tasks":[{"text":"...","subtasks":[{"text":"...","subtasks":[{"text":"..."}]}]}]}. Каждый пункт короткий и начинается с глагола. Не добавляй задач, которых нет в тексте.' + NO_CJK;
export const DESCRIBE_PROMPT = 'Напиши на русском краткое описание узла проекта: 2-4 предложения, что это и какой нужен результат. Верни только описание, без заголовка и пояснений.' + NO_CJK;

/** 8.09 П4: «Ещё подумай» — пользователь не принял предложение, нужен другой вариант. */
export const ALT_PROMPT = 'Пользователь недоволен, предложи другой вариант: 3 других коротких пункта, каждый начинается с глагола, без повторов прежних.' + NO_CJK;

export const LANGS = [
  { id: 'ru', flag: '🇷🇺', label: 'RU', name: 'Русский', to: 'русский' },
  { id: 'en', flag: '🇬🇧', label: 'EN', name: 'English', to: 'английский' },
  { id: 'zh', flag: '🇨🇳', label: 'ZH', name: '中文', to: 'китайский (упрощённый)' },
  { id: 'be', flag: '🇧🇾', label: 'BE', name: 'Беларуская', to: 'белорусский' },
] as const;
export type Lang = (typeof LANGS)[number]['id'];
export const translatePrompt = (lang: Lang) => `Переведи на ${LANGS.find((l) => l.id === lang)!.to}. Верни только перевод, без пояснений.`;
export const iconPrompt = (text: string, list: string[], strict = false) => `Подбери один эмодзи/иконку из списка для узла: ${text}. ${strict ? 'Прошлый ответ не содержал эмодзи из списка. Ответь ровно одним эмодзи из списка и больше ничем.' : 'Ответь только эмодзи.'}\nСписок: ${list.join(' ')}${NO_CJK}`;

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
/** Лимит текста задачи в открытом виде: совпадает с taskSchema.text (document.ts). Длиннее сервер отклоняет (400). */
export const TASK_TEXT_MAX = 400;
/** 8.2.5: максимум пунктов задач из одного ответа ИИ. */
export const AI_LIST_LIMIT = 100;
/** Первое предложение не длиннее max; без точки — обрезка по max. */
export const firstSentence = (s: string, max: number) => {
  const end = /[.!?](?=\s|$)/.exec(s.slice(0, max));
  return (end ? s.slice(0, end.index + 1) : s.slice(0, max)).trim();
};
/** Служебные фразы ИИ («Добавлена задача…», «Вот…») — не задачи. */
/* \b в JS не работает с кириллицей, поэтому граница слова — негативный просмотр вперёд. */
const SERVICE_LINE = /^(добавлен[аоы]?|создан[аоы]?|вот|конечно|могу|надеюсь)(?![а-яёa-z])|в центр карты|в узел(?![а-яёa-z])/i;
/** Строки списка из ответа становятся отдельными задачами, обычный текст — одной. */
/** Рассуждение и обращение к собеседнику — не задача, даже если оформлено пунктом списка (8.2.6 приёмка §1). */
const META_LINE = /(^|\s)(я|мы|вы|давайте|понял|поняла|подготовил[аи]?|подготовлю|исправил[аи]?|ошибся|ошиблась|извините|сожалею|спасибо|хорошо|ладно|сейчас|ниже|выше|план из|разбит[аоы]?|правы|это (?:ответ|список|план))(?![а-яёa-z])/i;
/** Списки ответа становятся задачами, только если это явный перечисленный список. Текст без списка задач не даёт. */
export function replyTasks(text: string) {
  const plain = (s: string) => s.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim().slice(0, TASK_TEXT_MAX);
  const rows = text.split('\n').map((r) => /^\s*(?:[-*•–]|\d+[.)])\s+(.+)$/.exec(r)?.[1]).filter((r): r is string => Boolean(r))
    .map(plain).filter((r) => r && !SERVICE_LINE.test(r) && !META_LINE.test(r) && !/\?$/.test(r));
  // 8.2.5: до 100 пунктов в одном ответе (раньше 20: «создай 50» → 20 предложено/добавлено)
  return rows.slice(0, AI_LIST_LIMIT);
}

/** Повтор, когда запрос на создание не дал блока действий: только блок, без прозы (8.2.6 приёмка §1). */
export const ACTIONS_ONLY_PROMPT = 'Повтори ответ СТРОГО одним блоком ```json с полем actions (массив действий) и без текста вне блока. ' +
  'Для «создай N задач/подзадач» — ОДНО действие add_subtasks с полем texts, где перечислены все N пунктов (или create_task по одному на каждую задачу). ' +
  'parentId — id узла из контекста (выбранного или запрошенного пользователем). Рассуждений, извинений и пояснений не пиши.';
/** Просьба создать: если модель не вернула блок действий, переспрашиваем один раз. */
export const CREATE_INTENT = /созда|добав|сделай|заведи|напиши задач|накидай/i;

/** Заголовок узла из ответа ИИ: текст из кавычек («…», „…“) или первое предложение до 80 символов; полный ответ — в заметку. */
export function aiNodeTitle(answer: string): { title: string; note: string | null } {
  const plain = answer.replace(/\*\*|__/g, '').trim();
  const first = plain.split('\n')[0].replace(/^#+\s*/, '').trim();
  const quoted = /[«„"“]([^»“"”\n]{2,80})[»“"”]/.exec(plain)?.[1]?.trim();
  const title = (quoted || firstSentence(first, 80) || 'Ответ ИИ').slice(0, 80);
  return { title, note: plain !== title ? plain.slice(0, 14000) : null };
}
const lines = (value: unknown, max: number) => (Array.isArray(value) ? value : typeof value === 'string' ? value.split('\n') : [])
  .map((x: unknown) => (typeof x === 'string' ? x : x && typeof x === 'object' ? String((x as Record<string, unknown>).text ?? (x as Record<string, unknown>).title ?? (x as Record<string, unknown>).name ?? '') : ''))
  .map((x) => x.replace(/^\s*(?:[-*•–]|\d+[.)])\s*/, '').replace(/\s+/g, ' ').trim().slice(0, TASK_TEXT_MAX)).filter((x, i, all) => x && all.indexOf(x) === i).slice(0, max);

export function parseTasks(raw: string) { const data = looseJson(raw); return data ? lines(data.tasks, AI_LIST_LIMIT) : null; }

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
interface CtxNode { id: string; text: string; parentId?: string | null; children: string[]; status: string; note?: string; dueAt?: string; icon?: string; tasks?: Array<{ text: string; done: boolean; dueAt?: string }> }
interface CtxMap { title: string; rootId: string; centers?: string[]; nodes: Record<string, CtxNode> }
/** С согласием — тексты узлов, задач и заметок. Без него — только структура, статусы и сроки. */
export function mapContext(map: CtxMap, allowed: boolean, today: string, limit = 24_000, selectedId: string | null = null) {
  const out: string[] = [], seen = new Set<string>();
  let n = 0;
  const walk = (id: string, depth: number, path: string) => {
    const node = map.nodes[id];
    if (!node || seen.has(id)) return;
    seen.add(id); n += 1;
    const done = (node.tasks ?? []).filter((t) => t.done).length, pad = '  '.repeat(Math.min(depth, 8));
    const facts = [STATUS[node.status] ?? node.status, node.dueAt ? `срок ${node.dueAt}` : '', node.tasks?.length ? `задач сделано ${done} из ${node.tasks.length}` : ''].filter(Boolean).join(', ');
    // 8.2.6 §2: модель видит глубину, родителя, иконку и выделение — чтобы выбирать правильные id и области.
    const place = [`глубина ${depth + 1}`, node.id === map.rootId || depth === 0 ? 'центр' : `родитель ${node.parentId ?? '—'}`, node.icon ? `иконка ${node.icon}` : '', node.id === selectedId ? 'выделен' : ''].filter(Boolean).join(', ');
    out.push(`${pad}- ${allowed ? node.text.replace(/\s+/g, ' ') : `Узел ${path}`} [id ${node.id}] [${place}; ${facts}]`);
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

/* ---------- 8.09 П3: контекст одного узла для промптов ---------- */

/** Минимум полей узла и связи, которые нужны промптам. Совместим с MindNode/MindLink. */
export interface NodeCtxSource {
  nodes: Record<string, { id: string; text: string; parentId: string | null; children: string[]; status?: string; note?: string; dueAt?: string; tasks?: Array<{ text: string; done: boolean; dueAt?: string }> }>;
  links?: Array<{ fromId: string; toId: string; label?: string }>;
}

/**
 * Компактный контекст одного узла: текст, описание, задачи, до 8 детей, родитель, связи.
 * allowed = есть согласие на чтение карты. Без него тексты скрыты: остаются структура, статусы и сроки.
 */
export function nodeContext(map: NodeCtxSource, nodeId: string, allowed: boolean, limit = 3000): string {
  const node = map.nodes[nodeId];
  if (!node) return '';
  const clip = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);
  const label = (id: string) => (allowed ? clip(map.nodes[id]?.text ?? '', 120) : 'скрыт');
  const parent = node.parentId ? map.nodes[node.parentId] : undefined;
  const kids = node.children.map((id) => map.nodes[id]).filter(Boolean);
  const tasks = node.tasks ?? [];
  const links = (map.links ?? []).filter((l) => l.fromId === nodeId || l.toId === nodeId);
  const status = STATUS[node.status ?? 'none'] ?? node.status ?? 'без статуса';
  const out: string[] = [];
  out.push(`Узел: ${allowed ? clip(node.text, 200) : 'скрыт (нет согласия на чтение)'} [id ${node.id}, ${status}${node.dueAt ? `, срок ${node.dueAt}` : ''}]`);
  if (parent) out.push(`Родитель: ${label(parent.id)}`);
  if (allowed && node.note?.trim()) out.push(`Описание: ${clip(node.note, 600)}`);
  if (allowed) {
    if (tasks.length) out.push(`Задачи: ${tasks.slice(0, 12).map((t) => `${t.done ? '[сделано] ' : ''}${clip(t.text, 160)}`).join('; ')}`);
    if (kids.length) out.push(`Дети (${kids.length}): ${kids.slice(0, 8).map((k) => clip(k.text, 120)).join('; ')}${kids.length > 8 ? '; …' : ''}`);
    const others = links.map((l) => {
      const other = l.fromId === nodeId ? l.toId : l.fromId;
      return `${l.label ? `${clip(l.label, 60)}: ` : ''}${clip(map.nodes[other]?.text ?? '', 120)}`;
    });
    if (others.length) out.push(`Связи: ${others.slice(0, 6).join('; ')}`);
  } else {
    const done = tasks.filter((t) => t.done).length;
    if (tasks.length) out.push(`Задач: ${tasks.length}, сделано ${done}`);
    if (kids.length) out.push(`Дочерних узлов: ${kids.length}, статусы: ${kids.slice(0, 8).map((k) => STATUS[k.status ?? 'none'] ?? 'без статуса').join(', ')}`);
    if (links.length) out.push(`Связей: ${links.length}`);
  }
  return out.join('\n').slice(0, limit);
}

/* ---------- 8.08: узлы, дерево, GDD, протокол, штурм и названия ---------- */

export const GDD_SECTIONS = ['Жанр', 'Сеттинг', 'Механики', 'Персонажи', 'Уровни', 'Монетизация', 'Технический стек'] as const;
export const PROJECT_PROMPT = 'Ты — помощник по планированию проектов. На основе описания создай полную структуру карты: центральный узел, 4-8 дочерних узлов (ветки), в каждом 2-5 задач, связи между узлами, иконки (эмодзи), примерные сроки. Верни JSON: {"nodes":[{"id":"...","text":"...","icon":"...","children":["..."],"tasks":[{"text":"...","days":N}]}],"links":[{"from":"...","to":"..."}]}. Первый узел в списке — центральный; дочерние узлы перечисляются в children по id. Только JSON, без пояснений.' + NO_CJK;
export const GDD_PROMPT = `Ты — геймдизайнер. По описанию игры составь GDD: ровно 7 разделов с названиями ${GDD_SECTIONS.join(', ')}. В каждом 2-4 задачи для разработки. Верни JSON: {"sections":[{"title":"Жанр","tasks":["..."]}]}. Только JSON.${NO_CJK}`;
export const BRAINSTORM_PROMPT = 'Сгенерируй 10-15 идей по теме. Идеи короткие и конкретные, без нумерации. Верни JSON: {"ideas":["...","..."]}. Только JSON.' + NO_CJK;
export const PROTOCOL_PROMPT = 'Из текста встречи извлеки: участников, решения, задачи с дедлайнами. Верни JSON: {"participants":["..."],"decisions":["..."],"tasks":[{"text":"...","assignee":"...","days":N}]}. Если ответственный не назван, assignee — пустая строка. days — сколько дней до срока. Только JSON.' + NO_CJK;
export const NAMES_PROMPT = 'Предложи 10 вариантов названия. Короткие (до 6 слов), разные по смыслу, без кавычек. Верни JSON: {"names":["...","..."]}. Только JSON.' + NO_CJK;

/** Элемент предложенного дерева. id нужен для связей и правки в превью. */
export interface Item { id: string; text: string; icon?: string; note?: string; days: number | null; tasks: Array<{ text: string; days: number | null }>; children: Item[] }
/** Связь графа: label — текстовая причина; без неё связь не создаётся (8.2.6 §1, пункт 4). */
export interface Graph { roots: Item[]; links: Array<{ from: string; to: string; label?: string }> }
const linkLabel = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 140);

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
  const links = arr(data.links).map((l) => ({ from: idOf.get(String(obj(l).from).trim()), to: idOf.get(String(obj(l).to).trim()), label: linkLabel(obj(l).label) }))
    .filter((l): l is { from: string; to: string; label: string } => Boolean(l.from && l.to && l.from !== l.to)).slice(0, 20);
  return { roots: [top], links };
}

/** «Развить с ИИ»: дерево. Дети — ссылки по id; корни — узлы, на которые никто не ссылается. Глубина до 3, без циклов. */
export function parseTree(raw: string): Graph | null {
  const data = looseJson(raw);
  if (!data) return null;
  const byRef = new Map<string, Record<string, unknown>>();
  for (const n of arr(data.nodes).map(obj)) {
    const ref = String(n.id ?? n.text ?? '').trim();
    if (ref && title(n) && !byRef.has(ref)) byRef.set(ref, n);
  }
  const kidsOf = (n: Record<string, unknown>) => arr(n.children)
    .map((c) => String(c && typeof c === 'object' ? obj(c).id ?? obj(c).text ?? '' : c).trim()).filter((r) => byRef.has(r));
  const referenced = new Set<string>();
  for (const n of byRef.values()) for (const c of kidsOf(n)) referenced.add(c);
  const seq = { n: 0 }, idOf = new Map<string, string>(), placed = new Set<string>();
  const build = (ref: string, depth: number): Item | null => {
    if (placed.has(ref) || depth > 3) return null;
    const n = byRef.get(ref)!;
    placed.add(ref);
    const icon = typeof n.icon === 'string' ? n.icon.trim().slice(0, 8) : '';
    const item = makeItem(seq, title(n), { icon: icon || undefined, tasks: taskList(n.tasks).map((t) => ({ text: t.text, days: t.days })) });
    idOf.set(ref, item.id);
    for (const c of kidsOf(n)) { if (item.children.length >= 8) break; const kid = build(c, depth + 1); if (kid) item.children.push(kid); }
    return item;
  };
  const roots: Item[] = [];
  for (const ref of byRef.keys()) if (!referenced.has(ref)) { const it = build(ref, 1); if (it) roots.push(it); }
  // Узлы, оставшиеся без места (цикл ссылок), не теряем: ставим корнями.
  for (const ref of byRef.keys()) if (!placed.has(ref)) { const it = build(ref, 1); if (it) roots.push(it); }
  if (!roots.length) return null;
  const seen = new Set<string>(), links: Array<{ from: string; to: string; label?: string }> = [];
  for (const l of arr(data.links).map(obj)) {
    const from = idOf.get(String(l.from ?? '').trim()), to = idOf.get(String(l.to ?? '').trim());
    if (!from || !to || from === to || seen.has(`${from}>${to}`)) continue;
    seen.add(`${from}>${to}`); links.push({ from, to, label: linkLabel(l.label) });
  }
  return { roots: roots.slice(0, 8), links: links.slice(0, 30) };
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

/** 8.2.7 §3: ИИ рисует простую SVG-иконку. Разбор и очистка — в svg-icon.ts. */
export const svgIconPrompt = (text: string) => `Нарисуй простую SVG-иконку для узла: «${text}». Ответь только кодом <svg>…</svg> без пояснений.
Требования: viewBox="0 0 24 24"; только фигуры path, circle, rect, line, polyline, polygon, ellipse; один-два цвета через fill или stroke; без текста, без <text>, без <g>, без стилей, скриптов, изображений, ссылок и анимации.${NO_CJK}`;
