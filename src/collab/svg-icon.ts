/**
 * 8.2.7 §3: SVG-иконка, которую пишет ИИ. Чистая функция: без сети, без DOM.
 *
 * Правило: в карту попадает только то, что вернул `sanitizeSvgIcon`, в каноническом виде.
 * Сервер принимает `customSvg` только если он уже канонический (`isCanonicalSvgIcon`), поэтому
 * обойти очистку через прямой запрос нельзя.
 *
 * Разрешено: svg (корень) и фигуры path, circle, rect, line, polyline, polygon, ellipse;
 * у каждой фигуры — короткий список атрибутов с жёсткой проверкой значения.
 * Всё остальное (script, style, foreignObject, image, use, animate*, text, g, on*, href, url(), внешние ссылки) отбрасывается.
 */

export const SVG_ICON_MAX_BYTES = 12 * 1024;
/** Ответ модели длиннее этого не разбираем вовсе. */
const MAX_INPUT_CHARS = 64 * 1024;
const MAX_ELEMENTS = 300;

const SHAPES = new Set(['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse']);

const NUMBER = /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?(px)?\s*$/i;
const UNIT_0_1 = /^\s*(0|1|0?\.\d+|1\.0+)\s*$/;
const PATH_DATA = /^[\sMmLlHhVvCcSsQqTtAaZz0-9.,+\-eE]*$/;
const POINTS = /^[\s0-9.,+\-eE]*$/;
const PAINT = /^(none|currentColor|#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|rgba?\([\d\s.,%]+\))$/;

/** Атрибуты фигур: имя → проверка значения. Всё, чего нет в списке, отбрасывается. */
const ATTRIBUTES: Record<string, RegExp> = {
  d: PATH_DATA, points: POINTS,
  cx: NUMBER, cy: NUMBER, r: NUMBER, rx: NUMBER, ry: NUMBER,
  x: NUMBER, y: NUMBER, x1: NUMBER, y1: NUMBER, x2: NUMBER, y2: NUMBER,
  width: NUMBER, height: NUMBER, 'stroke-width': NUMBER,
  opacity: UNIT_0_1, 'fill-opacity': UNIT_0_1, 'stroke-opacity': UNIT_0_1,
  fill: PAINT, stroke: PAINT,
  'stroke-linecap': /^(butt|round|square)$/, 'stroke-linejoin': /^(miter|round|bevel)$/,
  'fill-rule': /^(nonzero|evenodd)$/,
};

type Element = { name: string; attrs: Array<[string, string]>; children: Element[] };

export type SvgIconResult =
  | { ok: true; svg: string; dropped: string[] }
  | { ok: false; reason: string };

const fail = (reason: string): SvgIconResult => ({ ok: false, reason });

/** Разбор разметки. Текст между тегами игнорируется; `<` в тексте и незакрытые теги — ошибка. */
function parse(src: string): Element | string {
  const TAG = /<(\/?)([A-Za-z][A-Za-z0-9:-]*)((?:\s+[A-Za-z_:][-A-Za-z0-9_:.]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
  const ATTR = /([A-Za-z_:][-A-Za-z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const text = src.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '');
  if (/<!/.test(text)) return 'недопустимая разметка (DOCTYPE или CDATA)';
  let root: Element | null = null; const stack: Element[] = []; let pos = 0; let m: RegExpExecArray | null;
  while ((m = TAG.exec(text))) {
    if (text.slice(pos, m.index).includes('<')) return 'битая разметка';
    pos = TAG.lastIndex;
    const [, closing, name, attrText, selfClosing] = m;
    if (closing) {
      if (!stack.length || stack[stack.length - 1].name !== name || selfClosing) return 'битая разметка';
      stack.pop(); continue;
    }
    const el: Element = { name, attrs: [], children: [] };
    for (const a of attrText.matchAll(ATTR)) el.attrs.push([a[1], a[2] ?? a[3] ?? a[4] ?? '']);
    if (!stack.length) {
      if (root || name !== 'svg' || selfClosing) return 'корень должен быть <svg>';
      root = el;
    } else stack[stack.length - 1].children.push(el);
    if (!selfClosing) stack.push(el);
  }
  if (text.slice(pos).includes('<') || stack.length || !root) return 'битая разметка';
  return root;
}

const escapeAttr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Очистка готового SVG. Результат — каноническая строка `<svg width="24" height="24" viewBox="0 0 24 24">…</svg>`. */
export function sanitizeSvgIcon(raw: string): SvgIconResult {
  if (typeof raw !== 'string' || !raw.trim()) return fail('пустой ответ');
  if (raw.length > MAX_INPUT_CHARS) return fail('слишком длинный ответ');
  const root = parse(raw);
  if (typeof root === 'string') return fail(root);
  const dropped = new Set<string>();
  let count = 0; let tooMany = false;
  const emit = (el: Element): string => {
    count += 1;
    if (count > MAX_ELEMENTS) { tooMany = true; return ''; }
    // Фигуры не содержат вложенных элементов: всё, что внутри, отбрасывается.
    for (const child of el.children) dropped.add(`${child.name} внутри ${el.name}`);
    const attrs: string[] = [];
    for (const [name, value] of el.attrs) {
      const check = ATTRIBUTES[name];
      if (check && check.test(value) && value.length <= 4000) attrs.push(`${name}="${escapeAttr(value)}"`);
      else dropped.add(`атрибут ${name}`);
    }
    return `<${el.name}${attrs.length ? ` ${attrs.join(' ')}` : ''}/>`;
  };
  const shapes: string[] = [];
  for (const el of root.children) {
    if (SHAPES.has(el.name)) shapes.push(emit(el));
    else dropped.add(el.name);
  }
  for (const [name] of root.attrs) if (!['width', 'height', 'viewBox', 'xmlns'].includes(name)) dropped.add(`атрибут ${name}`);
  if (tooMany) return fail('слишком много фигур');
  const inner = shapes.filter(Boolean);
  if (!inner.length) return fail('нет ни одной допустимой фигуры');
  const svg = `<svg width="24" height="24" viewBox="0 0 24 24">${inner.join('')}</svg>`;
  if (new TextEncoder().encode(svg).length > SVG_ICON_MAX_BYTES) return fail('больше 12 КБ после очистки');
  return { ok: true, svg, dropped: [...dropped].sort() };
}

/** Принимает в карту только канонический результат очистки (сервер и схема). */
export function isCanonicalSvgIcon(value: string): boolean {
  const result = sanitizeSvgIcon(value);
  return result.ok && result.svg === value;
}

/** Достаёт `<svg>…</svg> ` из ответа модели: снимает размышления, ```-обёртки и пояснения. */
export function extractSvg(raw: string): string | null {
  const text = raw.replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').replace(/```(?:svg|xml)?/gi, '');
  const start = text.search(/<svg[\s>]/i);
  if (start < 0) return null;
  const end = text.toLowerCase().lastIndexOf('</svg>');
  if (end < start) return null;
  return text.slice(start, end + '</svg>'.length);
}
