// 8.2.7 §3: санитайзер SVG-иконок. Запуск: npx tsx tests/svg-icon-unit.mjs
// Проверяет: безопасная иконка проходит; вредоносные части обрезаются; битый/пустой ввод — ошибка;
// результат идемпотентен (повторная очистка не меняет строку), что нужно схеме сервера.
import assert from 'node:assert/strict';
import { extractSvg, isCanonicalSvgIcon, sanitizeSvgIcon, SVG_ICON_MAX_BYTES } from '../src/collab/svg-icon.ts';

const ok = (raw) => { const r = sanitizeSvgIcon(raw); assert.equal(r.ok, true, `должен пройти: ${r.ok ? '' : r.reason}`); return r; };
const bad = (raw, re) => { const r = sanitizeSvgIcon(raw); assert.equal(r.ok, false, 'должен быть отклонён'); assert.match(r.reason, re); };

// 1) Обычная иконка проходит, корень каноничен, результат идемпотентен.
const plain = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#3366cc"/><path d="M4 12 L20 12" stroke="white" stroke-width="2" stroke-linecap="round"/></svg>';
const clean = ok(plain);
assert.equal(clean.svg.startsWith('<svg width="24" height="24" viewBox="0 0 24 24">'), true, 'канонический корень');
assert.equal(sanitizeSvgIcon(clean.svg).svg, clean.svg, 'повторная очистка не меняет результат');
assert.equal(isCanonicalSvgIcon(clean.svg), true, 'канонический результат принимается схемой');
assert.equal(isCanonicalSvgIcon(plain), false, 'неочищенная строка схемой не принимается');

// 2) Вредоносное: скрипт, обработчики, внешние ссылки, url(), foreignObject, image, use, анимация, style, текст.
const evil = `<svg viewBox="0 0 24 24" onload="alert(1)">
  <script>alert(1)</script>
  <circle cx="12" cy="12" r="8" onclick="steal()" fill="url(#g)" style="fill:red"/>
  <path d="M1 1 L23 23" href="javascript:alert(1)"/>
  <path d="M2 2 L22 2" xlink:href="https://evil.example/x.svg"/>
  <image href="https://evil.example/a.png" width="24" height="24"/>
  <foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><img src=x onerror="alert(1)"/></div></foreignObject>
  <use href="https://evil.example/s.svg#a"/>
  <style>circle { fill: url(https://evil.example/x) }</style>
  <animate attributeName="r" from="1" to="20" dur="1s"/>
  <text x="0" y="10">Hi</text>
  <rect x="1" y="1" width="4" height="4"><set attributeName="x" to="9"/></rect>
</svg>`;
const cut = ok(evil);
for (const word of ['script', 'onload', 'onclick', 'onerror', 'href', 'xlink', 'javascript', 'https', 'url(', 'foreign', 'image', 'use', 'style', 'animate', 'set', 'text', 'alert', 'steal']) {
  assert.equal(cut.svg.toLowerCase().includes(word), false, `в очищенной иконке не должно быть «${word}»`);
}
assert.match(cut.svg, /<circle cx="12" cy="12" r="8"\/>/, 'безопасная часть (круг) осталась');
assert.match(cut.svg, /<path d="M1 1 L23 23"\/>/, 'путь без href остался');
assert.ok(cut.dropped.includes('script'), 'список отброшенного содержит script');
assert.ok(cut.dropped.includes('атрибут onclick'), 'обработчик отмечен как отброшенный');
assert.equal(isCanonicalSvgIcon(cut.svg), true);

// 3) Пустой, только скрипт, только текст — честные ошибки.
bad('', /пустой/);
bad('<svg><script>alert(1)</script></svg>', /нет ни одной допустимой фигуры/);
bad('<svg><text>Привет</text><g><circle r="1" cx="1" cy="1"/></g></svg>', /нет ни одной допустимой фигуры/);

// 4) Битая разметка, не-svg корень, DOCTYPE/CDATA, сущности, текст с «<».
bad('<svg><path d="M0 0"></svg>', /битая разметка/);
bad('<svg><circle r="1" cx="1" cy="1"/>', /битая разметка/);
bad('<div><svg></svg></div>', /корень/);
bad('<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg><path d="M0 0 L&x;"/></svg>', /DOCTYPE/);
bad('<svg><![CDATA[<script>]]></svg>', /DOCTYPE или CDATA/);
bad('<svg><path d="M0 0"/> 1 < 2 </svg>', /битая разметка/);

// 5) Цвет и числа: сущности и url() отбрасываются, атрибут не проходит.
const sneaky = ok('<svg><path d="M0 0 L5 5" fill="&#x6a;avascript:alert(1)" stroke="url(#x)"/></svg>');
assert.equal(sneaky.svg.includes('fill='), false);
assert.equal(sneaky.svg.includes('stroke='), false);
assert.equal(sneaky.svg.includes('path d="M0 0 L5 5"'), true);

// 6) Лимиты: ≤300 фигур и ≤12 КБ после очистки.
const many = '<svg>' + '<circle cx="1" cy="1" r="1"/>'.repeat(301) + '</svg>';
bad(many, /слишком много фигур/);
// Четыре пути по 3400 символов «d» (каждый проходит лимит 4000) дают ~13.6 КБ после очистки, вход — 14 КБ.
const heavy = '<svg>' + Array.from({ length: 4 }, () => `<path d="${'M1 1 L2 2 '.repeat(340)}"/>`).join('') + '</svg>';
const heavyRes = sanitizeSvgIcon(heavy);
assert.equal(heavyRes.ok, false, 'тяжёлая иконка отклоняется');
assert.match(heavyRes.reason, /12 КБ/);
assert.ok(SVG_ICON_MAX_BYTES === 12 * 1024);
const limit = ok(`<svg>${'<path d="M1 1 L2 2"/>'.repeat(200)}</svg>`);
assert.ok(new TextEncoder().encode(limit.svg).length <= SVG_ICON_MAX_BYTES);

// 7) Ответ модели: обёртки и размышления снимаются, без SVG — null.
assert.equal(extractSvg('<think>план</think>```svg\n<svg><circle r="1" cx="1" cy="1"/></svg>\n```'), '<svg><circle r="1" cx="1" cy="1"/></svg>');
assert.equal(extractSvg('Извините, не могу.'), null);
assert.equal(extractSvg('<svg><path d="M0 0"/>'), null, 'незакрытый svg не извлекается');
assert.equal(sanitizeSvgIcon(extractSvg('Вот: <svg><circle r="1" cx="1" cy="1"/></svg>') ?? '').ok, true);

console.log('OK: svg-icon-unit — безопасная иконка, очистка вредоносного, ошибки, лимиты, извлечение ответа ИИ');
