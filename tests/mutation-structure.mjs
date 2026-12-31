// 8.2.6 §1 (корень 400/409 после «создай 100 подзадач»). Проверяем реальными функциями:
// применение ИИ-действия → diff → страж с проверкой итоговой карты (docSchema) → применение на сервере.
import assert from 'node:assert/strict';
import sodium from 'libsodium-wrappers-sumo';
await sodium.ready;
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { mutationSchema, docSchema } = await import('../src/collab/document.ts');
const { guardChanges } = await import('../src/collab/send-guard.ts');
const { applyChanges, diffDocuments } = await import('../src/collab/merge.ts');
const { applyAiActions } = await import('../src/legacy/utils/aiActions.ts');
const { COLOR_ORDER } = await import('../src/legacy/types/mindmap.ts');
const { sealDoc } = await import('../src/collab/crypto/envelope.ts');

const root = 'rootaaaaaaaa';
const KEY = new Uint8Array(32).fill(7);
// Карта как у владельца: корень «Развитие ИИ» с 27 задачами по 4 подзадачи (136 узлов).
function ownerMap() {
  const nodes = { [root]: { id: root, parentId: null, text: 'Развитие ИИ', children: [], status: 'none' } };
  let k = 0;
  for (let t = 0; t < 27; t += 1) {
    const tid = `t${t}`; nodes[root].children.push(tid);
    nodes[tid] = { id: tid, parentId: root, text: `Задача ${t}`, children: [], status: 'none', side: t % 2 ? 'left' : 'right' };
    for (let s = 0; s < 4; s += 1) { const sid = `s${k}`; k += 1; nodes[tid].children.push(sid); nodes[sid] = { id: sid, parentId: tid, text: `Подзадача ${t}.${s}`, children: [], status: 'none' }; }
  }
  return { id: 'm1', title: 'Развитие ИИ', rootId: root, layout: 'balanced', links: [], updatedAt: new Date().toISOString(), nodes };
}
const texts = (n) => Array.from({ length: n }, (_, i) => `Новая подзадача ${i + 1}`);
const valid = (doc) => docSchema.safeParse(doc).success;
const sendOk = (send) => mutationSchema.safeParse({ operationId: crypto.randomUUID(), label: 'x', changes: send }).success;

// 1) Все 14 цветов ветки проходят схему узла (раньше white/silver/graphite/black отвергались сервером).
{
  for (const color of COLOR_ORDER) {
    const before = ownerMap();
    const after = structuredClone(before);
    after.nodes[root].children.push('extra');
    after.nodes.extra = { id: 'extra', parentId: root, text: 'Цвет', children: [], status: 'none', color };
    const delta = diffDocuments(before, after);
    assert.equal(sendOk(delta), true, `цвет ${color} должен проходить схему`);
  }
  assert.equal(COLOR_ORDER.length, 14, 'палитра веток: 14 цветов');
}

// 2) Сценарий владельца: «создай 100 подзадач» к корню — открытая карта.
function hundredOn(before) {
  const res = applyAiActions(before, [{ type: 'add_subtasks', parentId: root, texts: texts(100) }], null, () => true);
  assert.equal(Object.keys(res.map.nodes).length - Object.keys(before.nodes).length, 100, '100 новых узлов');
  return res.map;
}
{
  const before = ownerMap();
  const after = hundredOn(before);
  const delta = diffDocuments(before, after);
  const guard = guardChanges(delta, before);
  assert.equal(guard.quarantined.length, 0, `открытая карта: в карантин ничего не должно попасть (${JSON.stringify(guard.quarantined)})`);
  assert.equal(guard.send.length, delta.length, 'открытая карта: все правки уходят одним пакетом');
  assert.equal(sendOk(guard.send), true, 'открытая карта: пакет проходит mutationSchema');
  const server = applyChanges(before, guard.send);
  assert.equal(valid(server), true, 'открытая карта: итоговый документ проходит docSchema');
  assert.equal(server.nodes[root].children.length, 27 + 100, 'открытая карта: 100 новых детей у корня');
}

// 3) То же на зашифрованной карте: тексты и заметки в шифртексте, структура открыта.
{
  const before = sealDoc(ownerMap(), KEY);
  const after = sealDoc(hundredOn(ownerMap()), KEY);
  const delta = diffDocuments(before, after);
  const guard = guardChanges(delta, before);
  assert.equal(guard.quarantined.length, 0, `зашифрованная карта: карантин пуст (${JSON.stringify(guard.quarantined)})`);
  assert.equal(sendOk(guard.send), true, 'зашифрованная карта: пакет проходит mutationSchema');
  assert.equal(valid(applyChanges(before, guard.send)), true, 'зашифрованная карта: итог проходит docSchema');
}

// 4) Одна новая подзадача отброшена (плохой цвет): родитель не должен слать ссылку на неё, остальные 99 — уходят.
{
  const before = ownerMap();
  const after = hundredOn(before);
  const delta = diffDocuments(before, after);
  const bad = delta.find((d) => d.scope === 'node' && d.key !== root && d.after?.text === 'Новая подзадача 50');
  const badId = bad.key;
  bad.after = { ...bad.after, color: 'magenta' }; // не из палитры — per-change отбрасывается
  const guard = guardChanges(delta, before);
  assert.equal(guard.quarantined.length, 1, 'одна плохая правка в карантине');
  assert.equal(guard.quarantined[0].path, `node:${badId}`, 'в карантине именно плохой узел');
  const server = applyChanges(before, guard.send);
  assert.equal(valid(server), true, 'итог проходит docSchema: ссылка на отброшенный узел снята');
  assert.equal(Object.keys(server.nodes).length - Object.keys(before.nodes).length, 99, '99 остальных подзадач на месте');
  assert.equal(server.nodes[root].children.includes(badId), false, 'у корня нет ссылки на отброшенный узел');
}

// 5) Сирота: узел с родителем, которого нет — не уходит, карта валидна.
{
  const before = ownerMap();
  const after = structuredClone(before);
  after.nodes.orphan = { id: 'orphan', parentId: 'ghost', text: 'Сирота', children: [], status: 'none' };
  const guard = guardChanges(diffDocuments(before, after), before);
  assert.equal(guard.send.some((d) => d.key === 'orphan'), false, 'сирота не уходит');
  assert.equal(valid(applyChanges(before, guard.send)), true, 'итог валиден');
}

// 6) Цикл: узел становится предком самого себя — ни один из узлов цикла не уходит.
{
  const before = ownerMap();
  const after = structuredClone(before);
  after.nodes.t0.parentId = 's0';
  after.nodes.s0.children = [...after.nodes.s0.children, 't0'];
  after.nodes.t0.children = [...after.nodes.t0.children]; // t0 — ребёнок s0, s0 — ребёнок t0
  const guard = guardChanges(diffDocuments(before, after), before);
  assert.equal(valid(applyChanges(before, guard.send)), true, 'цикл не уходит на сервер');
  assert.ok(guard.quarantined.length >= 1, 'цикл попадает в карантин');
}

// 7) Связь на несуществующий узел — map:links снимается, остальное уходит.
{
  const before = ownerMap();
  const after = structuredClone(before);
  after.links = [{ id: 'L1', fromId: 't0', toId: 'ghost' }];
  after.nodes.t1.text = 'Задача 1 (правка)';
  const guard = guardChanges(diffDocuments(before, after), before);
  assert.equal(guard.send.some((d) => d.scope === 'map' && d.key === 'links'), false, 'связь на несуществующий узел не уходит');
  assert.equal(guard.send.some((d) => d.key === 't1'), true, 'остальные правки уходят');
  assert.equal(valid(applyChanges(before, guard.send)), true, 'итог валиден');
}

// 8) Без базы (старый вызов) — поведение прежнее: только посправочная проверка.
{
  const before = ownerMap();
  const after = hundredOn(before);
  assert.equal(guardChanges(diffDocuments(before, after)).send.length, 101, 'без базы пакет как раньше');
}

console.log('OK: 100 подзадач (открытая и зашифрованная карта) проходят схему и структуру; отброшенный ребёнок чинится ссылкой; сирота, цикл и битая связь не уходят; все 14 цветов принимаются');
