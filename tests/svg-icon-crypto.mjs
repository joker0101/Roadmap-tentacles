// 8.2.7 §3: поле customSvg в схеме и шифровании. Обе ветки: открытая (customSvg) и зашифрованная (customSvgEnc).
// Запуск: npx tsx tests/svg-icon-crypto.mjs  (сервер и база не нужны)
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as c from '../src/collab/crypto/core.ts';
import { cryptoReady, findPlaintext, isSealed, openNode, sealNode } from '../src/collab/crypto/envelope.ts';
import { mutationSchema } from '../src/collab/document.ts';
import { sanitizeSvgIcon } from '../src/collab/svg-icon.ts';

await cryptoReady();
const key = await c.newContentKey();
const svg = sanitizeSvgIcon('<svg><circle cx="12" cy="12" r="8" fill="#3366cc"/></svg>').svg;
const node = { id: 'n1', parentId: null, text: 'Узел', children: [], status: 'none', customSvg: svg };

// Ветка 1: шифрование — текста иконки в шифртексте нет, открытие возвращает тот же канонический SVG.
const sealed = sealNode(node, key, 'map-1');
assert.equal(sealed.customSvg, undefined, 'открытого customSvg в зашифрованном узле нет');
assert.equal(isSealed(sealed.customSvgEnc), true, 'customSvgEnc — шифртекст');
assert.equal(String(sealed.customSvgEnc).includes('circle'), false, 'в шифртексте не видна фигура');
assert.equal(findPlaintext({ nodes: { n1: sealed }, title: '' }), null, 'зашифрованная иконка проходит проверку карты');
assert.equal(openNode(sealed, [key], 'map-1').customSvg, svg, 'после открытия иконка та же');
assert.equal(openNode(sealed, [key], 'map-1').customSvgEnc, undefined);
// Ветка 2: открытый customSvg в карте — findPlaintext обязан его поймать (утечка при сбое шифрования).
assert.equal(findPlaintext({ nodes: { n1: { ...node, text: '' } }, title: '' }), 'customSvg');

// Схема: канонический SVG принимается в открытой и зашифрованной карте; мусор — нет.
const operationId = randomUUID();
const change = (after) => ({ operationId, label: 'Иконка', changes: [{ scope: 'node', key: 'n1', before: null, after }] });
assert.equal(mutationSchema.safeParse(change(node)).success, true, 'открытая каноническая иконка');
assert.equal(mutationSchema.safeParse(change(sealed)).success, true, 'зашифрованная иконка');
assert.equal(mutationSchema.safeParse(change({ ...node, customSvg: '<svg><script>alert(1)</script></svg>' })).success, false, 'вредоносный SVG отклоняется');
assert.equal(mutationSchema.safeParse(change({ ...node, customSvg: '<svg><circle r="1" cx="1" cy="1"/></svg>' })).success, false, 'не каноническая строка отклоняется');
assert.equal(mutationSchema.safeParse(change({ ...node, customSvgEnc: 'не шифртекст' })).success, false, 'customSvgEnc без шифртекста отклоняется');
const huge = sanitizeSvgIcon('<svg>' + '<path d="M1 1 L2 2"/>'.repeat(200) + '</svg>').svg;
assert.equal(huge.length <= 12 * 1024, true);
assert.equal(mutationSchema.safeParse(change({ ...node, customSvg: huge + ' '.repeat(12 * 1024) })).success, false, 'больше 12 КБ отклоняется');

console.log('OK: svg-icon-crypto — шифрование и открытая ветка customSvg, проверка карты, mutationSchema для обеих веток');
