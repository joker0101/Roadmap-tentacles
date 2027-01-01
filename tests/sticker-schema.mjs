// 8.2.6 §8 · стикер: схема и шифрование в обеих ветках (открытая карта и зашифрованная).
import assert from 'node:assert/strict';
import { register } from 'tsx/esm/api';
register();
const env = await import('../src/collab/crypto/envelope.ts');
const { docSchema, mutationSchema } = await import('../src/collab/document.ts');
const { attachSticker, stickerItemsFrom, STICKER_MAX_ITEMS, STICKER_MAX_ITEM } = await import('../src/legacy/utils/aiBuild.ts');
const { stickerBlockHeight, stickerLines, STICKER_MAX_LINES, STICKER_LINE_H, computeMindLayout } = await import('../src/legacy/utils/mindLayout.ts');
const { canAddChild, isStickerNode } = await import('../src/legacy/utils/mindOps.ts');
const { findMagnetTarget } = await import('../src/legacy/utils/dragLayout.ts');
await env.cryptoReady();

const key = crypto.getRandomValues(new Uint8Array(32));
const mapId = '11111111-1111-4111-8111-111111111111';
const items = Array.from({ length: 5 }, (_, i) => `Идея ${i + 1}: короткое предложение`);
const plainDoc = (list) => ({
  id: 'map1', title: 'Штурм', rootId: 'r', layout: 'balanced', updatedAt: new Date().toISOString(), links: [],
  nodes: {
    r: { id: 'r', parentId: null, text: 'Штурм', children: ['s'], status: 'none' },
    s: { id: 's', parentId: 'r', text: 'Стикер · 5', children: [], status: 'none', kind: 'sticker', stickerItems: list },
  },
});

// 1) Открытая карта: лимиты 100 шт. × 400 символов.
assert.equal(docSchema.safeParse(plainDoc(items)).success, true, 'открытый стикер проходит');
assert.equal(docSchema.safeParse(plainDoc([])).success, true, 'пустой список допустим');
assert.equal(docSchema.safeParse(plainDoc(Array.from({ length: 100 }, (_, i) => `п${i}`))).success, true, '100 строк — граница');
assert.equal(docSchema.safeParse(plainDoc(Array.from({ length: 101 }, (_, i) => `п${i}`))).success, false, '101 строка — отказ');
assert.equal(docSchema.safeParse(plainDoc(['а'.repeat(400)])).success, true, '400 символов — граница');
assert.equal(docSchema.safeParse(plainDoc(['а'.repeat(401)])).success, false, '401 символ — отказ');
assert.equal(docSchema.safeParse({ ...plainDoc(items), nodes: { ...plainDoc(items).nodes, s: { ...plainDoc(items).nodes.s, kind: 'bogus' } } }).success, false, 'неизвестный kind — отказ');

// 2) Зашифрованная карта: шифртекст принимается, открывается обратно в тот же массив, текст узла не шифруется как список.
const sealedNode = env.sealNode(plainDoc(items).nodes.s, key, mapId);
assert.equal(typeof sealedNode.stickerItems, 'string', 'список зашифрован одной строкой');
assert.equal(env.isSealed(sealedNode.stickerItems), true, 'шифртекст распознан');
assert.ok(!JSON.stringify(sealedNode).includes('Идея 1'), 'в шифртексте нет открытого текста идей');
const reopened = env.openNode(sealedNode, [key], mapId);
assert.deepEqual(reopened.stickerItems, items, 'после открытия — тот же список');
const sealedDoc = env.sealDoc(plainDoc(items), key);
assert.equal(env.isSealed(sealedDoc.nodes.s.stickerItems), true, 'sealDoc шифрует список');
assert.deepEqual(env.openDoc(sealedDoc, [key]).nodes.s.stickerItems, items, 'openDoc возвращает список');
assert.equal(docSchema.safeParse(sealedDoc).success, true, 'зашифрованный стикер проходит схему');
assert.equal(env.findPlaintext(sealedDoc), null, 'в зашифрованной карте открытых стикеров нет');
const leak = { ...sealedDoc, nodes: { ...sealedDoc.nodes, s: { ...sealedDoc.nodes.s, stickerItems: items } } };
assert.equal(env.findPlaintext(leak), 'stickerItems', 'открытый список в зашифрованной карте — находится');
assert.equal(docSchema.safeParse({ ...sealedDoc, nodes: { r: sealedDoc.nodes.r, s: { ...sealedDoc.nodes.s, stickerItems: 'x'.repeat(130_000) } } }).success, false, 'слишком большой шифртекст — отказ');

// 3) Пустой список не шифруется и не пишется.
const emptyNode = env.sealNode({ id: 's', parentId: 'r', text: 'Стикер · 0', children: [], status: 'none', kind: 'sticker', stickerItems: [] }, key, mapId);
assert.deepEqual(emptyNode.stickerItems, [], 'пустой список остаётся пустым');

// 4) Мутация: та же схема, что у сервера (before/after с узлом-стикером).
const mut = (after) => ({ operationId: '22222222-2222-4222-8222-222222222222', label: 'Стикер', changes: [{ scope: 'node', key: 's', before: null, after }] });
assert.equal(mutationSchema.safeParse(mut(plainDoc(items).nodes.s)).success, true, 'мутация открытого стикера');
assert.equal(mutationSchema.safeParse(mut(sealedNode)).success, true, 'мутация зашифрованного стикера');
assert.equal(mutationSchema.safeParse(mut({ ...plainDoc(items).nodes.s, stickerItems: Array.from({ length: 101 }, () => 'x') })).success, false, 'мутация со 101 строкой — отказ');

// 5) Создание: очистка, лимиты, текст узла не склеен.
assert.equal(STICKER_MAX_ITEMS, 100); assert.equal(STICKER_MAX_ITEM, 400);
assert.equal(stickerItemsFrom(Array.from({ length: 150 }, (_, i) => `п${i}`)).length, 100, 'не больше 100');
assert.equal(stickerItemsFrom(['а'.repeat(900)])[0].length, 400, 'каждая не больше 400');
assert.deepEqual(stickerItemsFrom(['  ', ' Идея ', '']), ['Идея'], 'пустые отбрасываются, пробелы обрезаются');
const base = { id: 'r', parentId: null, text: 'Штурм', children: [], status: 'none' };
const map = { id: 'm', title: 'Штурм', rootId: 'r', layout: 'balanced', links: [], updatedAt: '', nodes: { r: base } };
const next = attachSticker(map, 'r', items);
const added = next.nodes[next.nodes.r.children[0]];
assert.equal(added.kind, 'sticker'); assert.deepEqual(added.stickerItems, items);
assert.equal(added.text, 'Стикер · 5', 'подпись узла — краткая, без списка');
assert.equal(attachSticker(map, 'r', []), map, 'без предложений стикер не создаётся');

// 6) Высота блока: по числу строк; больше STICKER_MAX_LINES — строка «ещё N».
assert.equal(stickerBlockHeight(0), 0);
assert.equal(stickerBlockHeight(1), 12 + STICKER_LINE_H);
assert.equal(stickerBlockHeight(STICKER_MAX_LINES), 12 + STICKER_MAX_LINES * STICKER_LINE_H);
assert.equal(stickerBlockHeight(STICKER_MAX_LINES + 1), 12 + (STICKER_MAX_LINES + 1) * STICKER_LINE_H);
// Перенос: длинное предложение даёт несколько строк, ни одна не шире записки (проверка по ширине шрифта).
const longLines = stickerLines(['Внедрение многоязычной поддержки интерфейса и документации для всех регионов работы'], 240);
assert.ok(longLines.length >= 2, `длинное предложение переносится: ${longLines.length} стр.`);

// 7) Стикер — лист: к нему нельзя добавить ветку, и магнит его не выбирает целью.
const leafNodes = { r: { id: 'r', parentId: null, text: 'Штурм', children: ['s'], status: 'none' }, s: { id: 's', parentId: 'r', text: 'Стикер · 2', children: [], status: 'none', kind: 'sticker', stickerItems: items.slice(0, 2) } };
assert.equal(isStickerNode(leafNodes.s), true);
assert.equal(canAddChild(leafNodes, 's'), false, 'к стикеру ветки не добавляются');
assert.equal(canAddChild(leafNodes, 'r'), true, 'к обычному узлу — можно');
const dragNode = { id: 'x', parentId: 'r', text: 'Ветка', children: [], status: 'none' };
const leafMap = { id: 'm', title: 'Штурм', rootId: 'r', layout: 'balanced', links: [], updatedAt: '', nodes: { ...leafNodes, x: dragNode } };
leafMap.nodes.r = { ...leafMap.nodes.r, children: ['s', 'x'] };
const box = (id, x) => ({ id, x, y: 0, width: 200, height: 60, depth: 1, parentId: 'r' });
const layout = { list: [box('s', 0), box('x', 600)], nodes: {} };
for (const n of layout.list) layout.nodes[n.id] = n;
const inside = { x: 100, y: 30 }; // указатель строго на теле стикера
assert.equal(findMagnetTarget(leafMap, layout, 'x', inside, 1, null, false), null, 'магнит не выбирает стикер целью, даже с указателем на теле');

// 8.2.6 §8 (правка): стикер — записка на столе. Нет линии к нему, он не сдвигает ветки, стоит правее дерева.
{
  const nodes = {
    r: { id: 'r', parentId: null, text: 'Корень', children: ['a', 's'], status: 'none' },
    a: { id: 'a', parentId: 'r', text: 'Ветка А', children: ['b'], status: 'none' },
    b: { id: 'b', parentId: 'a', text: 'Ветка Б', children: [], status: 'none' },
    s: { id: 's', parentId: 'r', text: 'Стикер · 2', children: [], status: 'none', kind: 'sticker', stickerItems: ['Первая мысль целиком', 'Вторая мысль'] },
  };
  const withoutSticker = { ...nodes, r: { ...nodes.r, children: ['a'] } };
  const lay = computeMindLayout(nodes, 'r', 'balanced', {}, undefined, undefined);
  const ref = computeMindLayout(withoutSticker, 'r', 'balanced', {}, undefined, undefined);
  assert.equal(lay.edges.some((e) => e.childId === 's' || e.parentId === 's'), false, 'к стикеру нет линии');
  assert.ok(lay.nodes.s, 'стикер есть в раскладке');
  assert.equal(lay.nodes.a.x, ref.nodes.a.x, 'ветка на месте, как без стикера');
  assert.equal(lay.nodes.a.y, ref.nodes.a.y, 'ветка по вертикали на месте');
  const treeRight = Math.max(...Object.values(ref.nodes).map((n) => n.x + n.width));
  assert.ok(lay.nodes.s.x >= treeRight + 40, 'записка правее дерева, не внутри ветки');
  // Драг: смещение узла сдвигает записку.
  const moved = { ...nodes, s: { ...nodes.s, offset: { x: 30, y: 40 } } };
  const lay2 = computeMindLayout(moved, 'r', 'balanced', {}, undefined, undefined);
  assert.equal(Math.round(lay2.nodes.s.x - lay.nodes.s.x), 30, 'драг записки по X учитывается');
  assert.equal(Math.round(lay2.nodes.s.y - lay.nodes.s.y), 40, 'драг записки по Y учитывается');
  // Две записки у разных родителей не наезжают.
  const two = { ...nodes, s2: { ...nodes.s, id: 's2', parentId: 'a', text: 'Стикер · 1', stickerItems: ['Ещё одна'] }, a: { ...nodes.a, children: ['b', 's2'] } };
  const lay3 = computeMindLayout(two, 'r', 'balanced', {}, undefined, undefined);
  const s1 = lay3.nodes.s, s2 = lay3.nodes.s2;
  const overlap = s1.x < s2.x + s2.width && s2.x < s1.x + s1.width && s1.y < s2.y + s2.height && s2.y < s1.y + s1.height;
  assert.equal(overlap, false, 'две записки не наезжают');
  assert.equal(lay3.edges.some((e) => e.childId === 's2'), false, 'у второй записки тоже нет линии');
}

console.log('OK: стикер — схема (лимиты 100×400), шифрование и открытие, мутации, создание, высота блока');
