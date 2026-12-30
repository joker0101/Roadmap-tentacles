// 8.2.6 §1. Ошибка 400 «Неподдерживаемая правка карты»: причины и страж отправки.
// Проверяем реальной mutationSchema и реальным sealNode/sealChange, без браузера.
import assert from 'node:assert/strict';
// localStorage для карантина (в Node его нет).
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const sodium = (await import('libsodium-wrappers-sumo')).default;
await sodium.ready;
const { mutationSchema } = await import('../src/collab/document.ts');
const { guardChanges, MAX_CHANGES_PER_REQUEST } = await import('../src/collab/send-guard.ts');
const { fitToServerLimits } = await import('../src/collab/limits.ts');
const { diffDocuments } = await import('../src/collab/merge.ts');
const { sealNode, sealChange } = await import('../src/collab/crypto/envelope.ts');
const { attachList } = await import('../src/legacy/utils/aiBuild.ts');

const root = 'rootaaaaaaaa';
const cyr = (n) => 'Идея для карты '.repeat(Math.ceil(n / 15)).slice(0, n);
const mapOf = (nodes, extra = {}) => ({ id: 'm1', title: 'Карта', rootId: root, layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes, ...extra });
const base = () => mapOf({
  [root]: { id: root, parentId: null, text: 'Центр', children: ['n1', 'n2'], status: 'none' },
  n1: { id: 'n1', parentId: root, text: 'Этап 1', children: [], status: 'none' },
  n2: { id: 'n2', parentId: root, text: 'Этап 2', children: [], status: 'none' },
});
const ok = (changes) => mutationSchema.safeParse({ operationId: crypto.randomUUID(), label: 'x', changes }).success;

// 1) Причина, найденная на карте владельца: открытый текст узла длиннее 600 символов.
{
  const before = base();
  const after = structuredClone(before); after.nodes.n1.text = cyr(700);
  const raw = diffDocuments(before, after);
  assert.equal(ok(raw), false, 'открытый текст 700 символов должен не проходить схему (это и была причина 400)');
  const guard = guardChanges(raw);
  assert.equal(guard.send.length, 0, 'непроходящая правка не должна уходить на сервер');
  assert.equal(guard.quarantined.length, 1, 'непроходящая правка должна попасть в карантин, а не клинить очередь');
  // 2) Тот же текст после обрезки до лимита — проходит.
  const clipped = fitToServerLimits(after).doc;
  assert.equal(clipped.nodes.n1.text.length, 600, 'обрезка до 600');
  assert.equal(ok(diffDocuments(before, clipped)), true, 'обрезанный текст должен проходить схему');
}

// 3) Одна плохая правка не блокирует остальные: 901 ветка у одного узла, у другого — нормальная правка.
{
  const before = base();
  const after = structuredClone(before);
  after.nodes.n1.children = Array.from({ length: 901 }, (_, i) => `c${i}`);
  after.nodes.n2.text = 'Этап 2 (исправлен)';
  const guard = guardChanges(diffDocuments(before, after));
  assert.equal(guard.quarantined.length, 1, 'ровно одна правка в карантине');
  assert.equal(guard.quarantined[0].path, 'node:n1');
  assert.equal(guard.send.length, 1, 'хорошая правка уходит');
  assert.equal(guard.send[0].key, 'n2');
  assert.equal(ok(guard.send), true, 'отправляемое проходит схему целиком');
}

// 4) Карантин не повторяется каждый проход, пока правка не поменялась.
{
  const before = base();
  const after = structuredClone(before); after.nodes.n1.children = Array.from({ length: 901 }, (_, i) => `c${i}`);
  const again = guardChanges(diffDocuments(before, after));
  assert.equal(again.quarantined.length, 0, 'та же правка повторно не помечается (тост не спамит)');
  assert.equal(again.send.length, 0);
  const changedAgain = structuredClone(after); changedAgain.nodes.n1.children = Array.from({ length: 902 }, (_, i) => `c${i}`);
  assert.equal(guardChanges(diffDocuments(before, changedAgain)).quarantined.length, 1, 'изменённая правка снова проверяется');
}

// 5) Пакет больше лимита режется: остальное — на следующий проход.
{
  const nodes = { [root]: { id: root, parentId: null, text: 'Центр', children: [], status: 'none' } };
  const before = mapOf(nodes); const after = structuredClone(before);
  for (let i = 0; i < 1000; i += 1) { after.nodes[`k${i}`] = { id: `k${i}`, parentId: root, text: `Пункт ${i}`, children: [], status: 'none' }; after.nodes[root].children.push(`k${i}`); }
  const raw = diffDocuments(before, after);
  const guard = guardChanges(raw);
  assert.ok(guard.send.length <= MAX_CHANGES_PER_REQUEST, 'в одном запросе не больше лимита');
  assert.equal(guard.send.length, MAX_CHANGES_PER_REQUEST);
  assert.ok(guard.deferred > 0, 'остаток помечен как отложенный');
}

// 6) Вложения: адрес файла вместо dataUrl — проверяем адрес, большой dataUrl не даёт ложной карантинной записи.
{
  const before = base();
  const after = structuredClone(before);
  after.nodes.n1.attachments = [{ id: 'a1', name: 'big.png', mime: 'image/png', size: 15_000_000, dataUrl: 'data:image/png;base64,' + 'A'.repeat(15_000_000), kind: 'image', addedAt: new Date().toISOString() }];
  const guard = guardChanges(diffDocuments(before, after));
  assert.equal(guard.quarantined.length, 0, 'вложение ложно попало в карантин из-за большого dataUrl до загрузки');
}

// 7) Зашифрованная карта: та же правка с текстом 600 — проходит, плюс штурм-100 через attachList.
{
  const key = sodium.randombytes_buf(32);
  const mapId = '11111111-2222-3333-4444-555555555555';
  const before = base();
  const ideas = Array.from({ length: 100 }, (_, i) => `Идея номер ${i + 1}: ${cyr(40)}`);
  const after = attachList(before, 'n1', ideas);
  const raw = diffDocuments(before, after);
  const guard = guardChanges(raw);
  assert.equal(guard.quarantined.length, 0, `штурм-100 попал в карантин: ${JSON.stringify(guard.quarantined).slice(0, 200)}`);
  const sealedChanges = guard.send.map((c) => sealChange(c, key, mapId));
  assert.equal(mutationSchema.safeParse({ operationId: crypto.randomUUID(), label: 'x', changes: sealedChanges }).success, true, 'зашифрованный штурм-100 проходит схему');
  // Текст 600 символов в зашифрованной карте до и после шифрования.
  const sealed600 = sealNode({ id: 'n1', parentId: root, text: cyr(600), children: [], status: 'none' }, key, mapId);
  assert.equal(mutationSchema.safeParse({ operationId: crypto.randomUUID(), label: 'x', changes: [{ scope: 'node', key: 'n1', before: null, after: sealed600 }] }).success, true);
}

console.log('OK: 400 из-за открытого текста > 600 устранён; непроходящая правка в карантине, остальные уходят; пакет ≤ 900; штурм-100 на открытой и зашифрованной картах без 400');
