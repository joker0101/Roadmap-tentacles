// 8.2.6 §4 (чистая логика): плавное раздвигание, отсутствие телепортов и осцилляций, вставка между братьями по позиции.
import assert from 'node:assert/strict';
const { smoothStep, shiftLayout, SMOOTH_TAU_MS } = await import('../src/legacy/utils/dragSmooth.ts');
const { placeDraggedNode, insertAtDropPosition } = await import('../src/legacy/utils/dragLayout.ts');
const { computeWorkspaceLayout, computeWorkspaceStats } = await import('../src/legacy/utils/mindLayout.ts');
const { moveNode } = await import('../src/legacy/utils/mindOps.ts');

// 1) Сглаживание: сосед идёт к цели монотонно, без рывка за кадр и без обратного хода.
{
  let cur = { s: { x: 0, y: 0 } }; const path = [];
  let t = 0;
  for (let i = 0; i < 80; i += 1) {
    const r = smoothStep(cur, { s: { x: 100, y: 0 } }, 16, new Set());
    cur = r.next; path.push(cur.s.x); t += 16;
    if (r.settled) break;
  }
  for (let i = 1; i < path.length; i += 1) {
    assert.ok(path[i] >= path[i - 1] - 1e-9, `откат назад на кадре ${i}: ${path[i - 1]} → ${path[i]}`);
    assert.ok(path[i] - path[i - 1] < 25, `рывок ${path[i] - path[i - 1]} px за кадр`);
  }
  assert.equal(path.at(-1), 100, 'в итоге точно в цели');
  assert.ok(t < 1000, 'устаканивается за секунду');
  assert.ok(path[0] > 0 && path[0] < 25, `первый кадр — плавный сдвиг, а не телепорт: ${path[0]}`);
}

// 2) Перетаскиваемый узел следует за указателем без задержки.
{
  const r = smoothStep({ d: { x: 0, y: 0 } }, { d: { x: 300, y: 300 } }, 16, new Set(['d']));
  assert.deepEqual(r.next.d, { x: 300, y: 300 });
}

// 3) Время сглаживания: тау ~90 мс, за 16 мс — меньше пятой части разрыва.
{
  const r = smoothStep({ a: { x: 0, y: 0 } }, { a: { x: 100, y: 0 } }, 16, new Set());
  assert.ok(r.next.a.x > 10 && r.next.a.x < 20, `шаг ${r.next.a.x}`);
  assert.equal(SMOOTH_TAU_MS, 90);
}

// 4) Осцилляция: цель туда-сюда — позиция не уходит за пределы крайних целей.
{
  let cur = { a: { x: 0, y: 0 } };
  let min = 0, max = 0;
  for (let i = 0; i < 60; i += 1) {
    const target = { a: { x: i % 2 ? 40 : -40, y: 0 } };
    cur = smoothStep(cur, target, 16, new Set()).next;
    min = Math.min(min, cur.a.x); max = Math.max(max, cur.a.x);
  }
  assert.ok(max <= 40 && min >= -40, `вышли за цели: ${min}..${max}`);
  assert.ok(max - min < 80 * 0.6, `амплитуда качания гасится: ${max - min}`);
}

// 5) Смещение раскладки: рёбра следуют за концами; нулевое смещение — раскладка без изменений.
{
  const root = 'r';
  const map = { id: 'm', title: 't', rootId: root, layout: 'balanced', links: [], updatedAt: '2026-12-29T00:00:00.000Z', nodes: {
    [root]: { id: root, parentId: null, text: 'Центр', children: ['a', 'b'], status: 'none' },
    a: { id: 'a', parentId: root, text: 'Первая ветка', children: [], status: 'none', side: 'right', color: 'cyan' },
    b: { id: 'b', parentId: root, text: 'Вторая ветка', children: [], status: 'none', side: 'right', color: 'blue' },
  } };
  const layout = computeWorkspaceLayout(map, computeWorkspaceStats(map), undefined, map.appearance);
  const same = shiftLayout(layout, Object.fromEntries(layout.list.map((n) => [n.id, { x: n.x, y: n.y }])));
  assert.deepEqual(same.nodes.a, layout.nodes.a);
  const moved = shiftLayout(layout, { ...Object.fromEntries(layout.list.map((n) => [n.id, { x: n.x, y: n.y }])), b: { x: layout.nodes.b.x + 30, y: layout.nodes.b.y } });
  assert.equal(moved.nodes.b.x, layout.nodes.b.x + 30);
  const edgeB = layout.edges.find((e) => e.childId === 'b'), edgeMovedB = moved.edges.find((e) => e.childId === 'b');
  assert.ok(edgeB && edgeMovedB && Math.abs(edgeMovedB.x1 - (edgeB.x1 + 30)) < 1e-6, 'конец ребра следует за узлом');
}

// 6) Вставка между братьями: узел, отпущенный в зазор между A и B, встаёт между ними.
{
  const nodes = {
    r: { id: 'r', parentId: null, text: 'Центр', children: ['p', 'c'], status: 'none' },
    p: { id: 'p', parentId: 'r', text: 'Родитель', children: ['a', 'b'], status: 'none', side: 'right', color: 'cyan' },
    a: { id: 'a', parentId: 'p', text: 'Первая', children: [], status: 'none' },
    b: { id: 'b', parentId: 'p', text: 'Вторая', children: [], status: 'none' },
    c: { id: 'c', parentId: 'r', text: 'Пришедшая', children: [], status: 'none', side: 'right', color: 'blue' },
  };
  const map = { id: 'm', title: 't', rootId: 'r', layout: 'balanced', links: [], updatedAt: '2026-12-29T00:00:00.000Z', nodes };
  // Превью: узел уже в ветке p (в конце), раскладка показывает зазор — ищем место между a и b в ЭТОЙ раскладке.
  const preview = moveNode(map, 'c', 'p', 'inside');
  const lay = computeWorkspaceLayout(preview, computeWorkspaceStats(preview), undefined, preview.appearance);
  const A = lay.nodes.a, B = lay.nodes.b, C = lay.nodes.c;
  const vertical = Math.abs(A.y - B.y) >= Math.abs(A.x - B.x);
  const mid = vertical ? { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 } : { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  const topLeft = { x: mid.x - C.width / 2, y: mid.y - C.height / 2 };
  const placed = placeDraggedNode(map, 'c', topLeft, 'p', 'right');
  assert.deepEqual(placed.nodes.p.children, ['a', 'c', 'b'], `порядок веток: ${placed.nodes.p.children}`);
  assert.equal(placed.nodes.c.parentId, 'p', 'родитель — цель');
  assert.deepEqual(placed.nodes.r.children, ['p'], 'из корня ушёл');

  // Отпускание ниже всех братьев — в конец.
  const endPoint = vertical ? { x: B.x, y: B.y + B.height + 200 } : { x: B.x + B.width + 200, y: B.y };
  const atEnd = placeDraggedNode(map, 'c', endPoint, 'p', 'right');
  assert.deepEqual(atEnd.nodes.p.children, ['a', 'b', 'c'], 'за последним — в конец');

  // Отпускание выше всех — в начало.
  const startPoint = vertical ? { x: A.x, y: A.y - 400 } : { x: A.x - 400, y: A.y };
  const atStart = placeDraggedNode(map, 'c', startPoint, 'p', 'right');
  assert.deepEqual(atStart.nodes.p.children, ['c', 'a', 'b'], 'перед первым — в начало');
}

// 7) Тот же родитель: порядок не меняется; функция вставки ставит по позиции.
{
  const nodes = {
    r: { id: 'r', parentId: null, text: 'Центр', children: ['p'], status: 'none' },
    p: { id: 'p', parentId: 'r', text: 'Родитель', children: ['a', 'b'], status: 'none', side: 'right', color: 'cyan' },
    a: { id: 'a', parentId: 'p', text: 'Первая', children: [], status: 'none' },
    b: { id: 'b', parentId: 'p', text: 'Вторая', children: [], status: 'none' },
  };
  const map = { id: 'm', title: 't', rootId: 'r', layout: 'balanced', links: [], updatedAt: '2026-12-29T00:00:00.000Z', nodes };
  // Перетаскивание внутри того же родителя — порядок веток не трогаем (переставлять по позиции — отдельное решение).
  const sameParent = placeDraggedNode(map, 'a', { x: 99999, y: 99999 }, 'p', 'right');
  assert.deepEqual(sameParent.nodes.p.children, ['a', 'b'], 'тот же родитель: порядок не меняется');
  // Функция вставки сама по себе: позиция выше первого брата → в начало.
  const fn = insertAtDropPosition(map, 'p', 'b', { x: -99999, y: -99999 });
  assert.deepEqual(fn.nodes.p.children, ['b', 'a'], 'функция вставки ставит по позиции');
}

console.log('OK: раздвигание соседей плавное (без рывков, отката и качания); перетаскиваемый узел точно за указателем; рёбра следуют; вставка между братьями — по позиции отпускания');
