// 8.2.6 §1 (доработка): частичная отправка не стирает неотправленные правки.
// Сценарий: карантин (узел с 700 символами) + валидная правка + 950 новых узлов (остаток сверх 900).
// «Сервер» применяет только то, что прошло проверку; затем слияние ответа; затем следующий проход.
import assert from 'node:assert/strict';
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { mutationSchema } = await import('../src/collab/document.ts');
const { guardChanges, mergeAfterSend, MAX_CHANGES_PER_REQUEST } = await import('../src/collab/send-guard.ts');
const { diffDocuments, applyChanges } = await import('../src/collab/merge.ts');

const root = 'rootaaaaaaaa';
const mk = (nodes) => ({ id: 'm1', title: 'Карта', rootId: root, layout: 'balanced', links: [], updatedAt: '2026-12-29T00:00:00.000Z', nodes });
const base = mk({
  [root]: { id: root, parentId: null, text: 'Центр', children: ['n1', 'n2'], status: 'none' },
  n1: { id: 'n1', parentId: root, text: 'Этап 1', children: [], status: 'none' },
  n2: { id: 'n2', parentId: root, text: 'Этап 2', children: [], status: 'none' },
});
// Локальная правка пользователя.
const current = structuredClone(base);
current.nodes.n1.text = 'Э'.repeat(700);              // карантин: проверка не проходит
current.nodes.n2.text = 'Этап 2 (исправлен)';          // валидная
const bulk = [];
// 950 новых узлов под 10 родителями (по 95): каждый родитель в пределах лимита 900 веток, а всего правок > 900.
const parents = Array.from({ length: 10 }, (_, p) => `p${p}`);
for (const pid of parents) { current.nodes[pid] = { id: pid, parentId: root, text: `Раздел ${pid}`, children: [], status: 'none' }; current.nodes[root].children.push(pid); }
for (let i = 0; i < 950; i += 1) {                      // остаток сверх 900
  const id = `k${i}`, pid = parents[i % 10];
  current.nodes[id] = { id, parentId: pid, text: `Пункт ${i}`, children: [], status: 'none' };
  current.nodes[pid].children.push(id);
  bulk.push(id);
}

const raw = diffDocuments(base, current);
const guard = guardChanges(raw);
assert.equal(guard.quarantined.length, 1, 'карантин: ровно один узел (700 символов)');
assert.equal(guard.quarantined[0].path, 'node:n1');
assert.equal(guard.send.length, MAX_CHANGES_PER_REQUEST, 'в запрос уходит ровно лимит');
assert.ok(guard.deferred > 0, 'остаток сверх лимита отложен');
const leftover = guard.quarantined.length > 0 || guard.deferred > 0;
assert.equal(leftover, true);

// Сервер принимает отправленное.
const sentOk = mutationSchema.safeParse({ operationId: crypto.randomUUID(), label: 'x', changes: guard.send }).success;
assert.equal(sentOk, true, 'отправленная часть проходит схему сервера');
const serverDoc = applyChanges(base, guard.send);

// Старый путь (до фикса): ответ сервера + правки только во время запроса = пусто → карта затёрта.
const oldWay = applyChanges(serverDoc, diffDocuments(current, current));
assert.ok(oldWay.nodes.n1.text.length < 700, 'контроль: старый путь действительно теряет карантинную правку');

// Новый путь: слияние сохраняет неотправленное.
const next = mergeAfterSend(serverDoc, base, current, current, leftover);
assert.equal(next.nodes.n1.text.length, 700, 'карантинная правка сохранена локально');
assert.equal(next.nodes.n2.text, 'Этап 2 (исправлен)', 'валидная правка на месте');
assert.ok(next.nodes.k949, 'последний узел из остатка сохранён');
const stillPending = diffDocuments(serverDoc, next);
assert.ok(stillPending.some((c) => c.key === 'n1'), 'карантин остаётся в ожидании');
assert.ok(stillPending.filter((c) => c.scope === 'node' && c.key.startsWith('k')).length > 0, 'остаток ожидает следующего прохода');

// Следующий проход: карантин повторно не уходит тостом (дедуп), остаток уходит.
const pass2 = guardChanges(stillPending);
assert.equal(pass2.quarantined.length, 0, 'карантин не спамит тостом повторно');
assert.ok(pass2.send.length > 0, 'остаток уходит следующим проходом');
assert.ok(pass2.send.every((c) => c.key !== 'n1'), 'карантинная правка не уходит, пока её не изменили');

// Без неотправленного слияние ведёт себя как раньше (без регрессий).
const plain = mergeAfterSend(serverDoc, base, serverDoc, serverDoc, false);
assert.deepEqual(plain.nodes.n2, serverDoc.nodes.n2);

console.log(`OK: карантин и остаток >900 не стираются после частичной отправки; следующий проход отправляет остаток (${pass2.send.length})`);
