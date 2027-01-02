// 8.2.6 §2. ИИ умеет всё в рамках приличного. Мок-ответы модели → разбор → применение к карте.
import assert from 'node:assert/strict';
const { parseActions, isDeleteCommand, AI_ACTION_LIMIT, AI_BULK_NODES: AI_BULK_FROM_ACTIONS } = await import('../src/collab/ai-actions.ts');
const { CHAT_ACTIONS, CHAT_STRUCTURE, mapContext } = await import('../src/collab/ai-text.ts');
const { applyAiActions } = await import('../src/legacy/utils/aiActions.ts');
const { MAX_DEPTH } = await import('../src/legacy/types/mindmap.ts');

const root = 'rootaaaaaaaa';
const mapOf = (nodes, extra = {}) => ({ id: 'm1', title: 'Карта', rootId: root, layout: 'balanced', links: [], updatedAt: '2026-12-29T00:00:00.000Z', nodes, ...extra });
const node = (id, parentId, text, children = []) => ({ id, parentId, text, children, status: 'none' });
const reply = (text, actions) => `${text}\n\`\`\`json\n${JSON.stringify({ actions })}\n\`\`\``;
const allow = () => true;
const apply = (map, msg, opts = {}) => {
  const parsed = parseActions(reply('Готово.', msg.actions));
  const r = applyAiActions(map, parsed.actions, opts.selected ?? null, opts.canEdit ?? allow, { selectedIds: opts.selectedIds, allowDelete: isDeleteCommand(opts.userText ?? '') });
  return { parsed, r };
};
const levelOf = (nodes, id) => { let l = 1, p = nodes[id]?.parentId; while (p) { l += 1; p = nodes[p]?.parentId; } return l; };

// Карта: центр → две задачи → по две подзадачи у каждой.
const base = () => mapOf({
  [root]: node(root, null, 'Центр', ['t1', 't2']),
  t1: node('t1', root, 'Дизайн', ['s1', 's2']), s1: node('s1', 't1', 'Макеты'), s2: node('s2', 't1', 'Иконки'),
  t2: node('t2', root, 'Сервер', ['s3', 's4']), s3: node('s3', 't2', 'База'), s4: node('s4', 't2', 'API'),
}, { centers: [] });

// 0) Промпт содержит каталог: каждый тип действия из кода описан в CHAT_ACTIONS (не расходятся).
for (const type of ['create_task', 'create_subtask', 'add_subtasks', 'add_child_to_each', 'move_node', 'add_link', 'rename', 'set_status', 'set_due', 'set_note', 'set_icon', 'set_icons', 'delete_node', 'open_calendar', 'open_gantt', 'open_deadlines', 'open_home', 'create_project']) {
  assert.ok(CHAT_ACTIONS.includes(`"${type}"`), `в промпте нет действия ${type}`);
}
assert.ok(!/нельзя создавать задачи внутри задачи/i.test(CHAT_STRUCTURE), 'старая формулировка, из-за которой подзадача внутри задачи отклонялась');
assert.ok(/Подзадачу внутри задачи[^.]*МОЖНО/.test(CHAT_STRUCTURE), 'подзадача внутри задачи должна быть разрешена');

// 1) «создай каждой подзадаче ещё подзадачу» (скриншот) → одна подзадача каждой подзадаче задачи «Дизайн».
{
  const { parsed, r } = apply(base(), { actions: [{ type: 'add_child_to_each', scope: 'children', nodeId: 't1', text: 'Уточнить: {title}' }] });
  assert.equal(parsed.actions.length, 1);
  assert.equal(r.map.nodes.s1.children.length, 1, 'у первой подзадачи +1');
  assert.equal(r.map.nodes.s2.children.length, 1, 'у второй подзадачи +1');
  assert.equal(r.map.nodes[r.map.nodes.s1.children[0]].text, 'Уточнить: Макеты', '{title} подставлен');
  assert.equal(r.map.nodes.t2.children.length, 2, 'чужая ветка не тронута');
  assert.ok(r.log.some((l) => /Добавлено к подзадач: 2/.test(l)), `отчёт: ${r.log}`);
}

// 2) Подзадача внутри подзадачи (кейс со скриншота 29): создаётся до глубины 20.
{
  const { r } = apply(base(), { actions: [{ type: 'create_subtask', parentId: 's1', text: 'Палитра' }] });
  const child = r.map.nodes.s1.children[0];
  assert.ok(child, 'подзадача под подзадачей создана');
  assert.equal(levelOf(r.map.nodes, child), 4, 'уровень 4 (центр 1, задача 2, подзадача 3, её подзадача 4)');
}

// 3) Область descendants: всё поддерево «Дизайн» (2 подзадачи) → по одному ребёнку каждому узлу.
{
  const { r } = apply(base(), { actions: [{ type: 'add_child_to_each', scope: 'descendants', nodeId: 't1', text: 'Проверить: {title}' }] });
  assert.equal(r.map.nodes.t1.children.length, 2, 'сама задача не получила ребёнка по descendants');
  assert.equal(r.map.nodes.s1.children.length, 1);
  assert.equal(r.map.nodes.s2.children.length, 1);
  assert.equal(r.map.nodes.t2.children.length, 2, 'вне поддерева — без изменений');
}

// 4) Область selected: выделенные узлы (Ctrl-выделение) — каждому по одному ребёнку.
{
  const { r } = apply(base(), { actions: [{ type: 'add_child_to_each', scope: 'selected', text: 'Шаг' }] }, { selectedIds: ['s1', 's3', 's4'] });
  assert.deepEqual(['s1', 's3', 's4'].map((id) => r.map.nodes[id].children.length), [1, 1, 1]);
  assert.equal(r.map.nodes.s2.children.length, 0);
  const none = apply(base(), { actions: [{ type: 'add_child_to_each', scope: 'selected', text: 'Шаг' }] }, { selectedIds: [] });
  assert.ok(none.r.log.some((l) => /Выделенных узлов нет/.test(l)), 'без выделения — честный отказ');
}

// 5) Глубина: цепочка до уровня 20, у самого глубокого ребёнка создать нельзя — отчёт, не молчание.
{
  const nodes = { [root]: node(root, null, 'Центр', ['c1']) };
  // Цепочка c1..c19: уровни 2..20. Ребёнок у c19 (уровень 21) создавать нельзя — должен попасть в отчёт.
  for (let i = 1; i <= MAX_DEPTH - 1; i += 1) nodes[`c${i}`] = node(`c${i}`, i === 1 ? root : `c${i - 1}`, `Уровень ${i + 1}`, i < MAX_DEPTH - 1 ? [`c${i + 1}`] : []);
  nodes[root].children = ['c1'];
  const map = mapOf(nodes);
  const { r } = apply(map, { actions: [{ type: 'add_child_to_each', scope: 'descendants', nodeId: root, text: 'Ещё: {title}' }] });
  const deepest = Math.max(...Object.keys(r.map.nodes).map((id) => levelOf(r.map.nodes, id)));
  assert.equal(deepest, MAX_DEPTH, `глубина не выше ${MAX_DEPTH}, получено ${deepest}`);
  assert.ok(r.log.some((l) => new RegExp(`пределу глубины ${MAX_DEPTH}`).test(l)), `нет отчёта о глубине: ${r.log}`);
}

// 6) Лимит узлов за действие: карта из 400 узлов → не больше AI_BULK_NODES добавлено, остальное — в отчёте.
{
  const nodes = { [root]: node(root, null, 'Центр', []) };
  for (let i = 0; i < 400; i += 1) { nodes[`p${i}`] = node(`p${i}`, root, `Пункт ${i}`, []); nodes[root].children.push(`p${i}`); }
  const { r } = apply(mapOf(nodes), { actions: [{ type: 'add_child_to_each', scope: 'map', text: 'Идея' }] });
  const added = Object.keys(r.map.nodes).length - Object.keys(nodes).length;
  assert.equal(added, AI_BULK_FROM_ACTIONS, `добавлено ${added}, ожидалось ${AI_BULK_FROM_ACTIONS}`);
  assert.ok(r.log.some((l) => /лимиту/.test(l)), 'отчёт о лимите');
}

// 7) Блокировка: чужой заблокированный узел пропущен и назван в отчёте.
{
  const { r } = apply(base(), { actions: [{ type: 'add_child_to_each', scope: 'children', nodeId: 't1', text: 'X' }] }, { canEdit: (id) => id !== 's2' });
  assert.equal(r.map.nodes.s2.children.length, 0);
  assert.equal(r.map.nodes.s1.children.length, 1);
  assert.ok(r.log.some((l) => /заблокированы/.test(l)));
}

// 8) Удаление: без явной команды — не выполняется; с командой — выполняется, поддерево уходит.
{
  const msg = { actions: [{ type: 'delete_node', nodeId: 't2' }] };
  const no = apply(base(), msg, { userText: 'Почисти карту от сервера' });
  assert.ok(no.r.map.nodes.t2, 'без команды удаления узел на месте');
  assert.ok(no.r.log.some((l) => /прямой команде/.test(l)));
  const yes = apply(base(), msg, { userText: 'Удали задачу Сервер' });
  assert.equal(yes.r.map.nodes.t2, undefined, 'с командой — удалён');
  assert.equal(yes.r.map.nodes.s3, undefined, 'вместе с подзадачами');
  assert.ok(yes.r.log.some((l) => /Удалено узлов: 3/.test(l)), yes.r.log.join(' | '));
  assert.equal(isDeleteCommand('не удаляй ничего'), false, 'отрицание не считается командой');
  assert.equal(isDeleteCommand('удали узел Сервер'), true);
  const centre = apply(base(), { actions: [{ type: 'delete_node', nodeId: root }] }, { userText: 'удали' });
  assert.ok(centre.r.map.nodes[root], 'центр не удаляется');
}

// 9) Перемещение: к другому родителю; в собственную ветку и на глубину больше 20 — нельзя.
{
  const ok = apply(base(), { actions: [{ type: 'move_node', nodeId: 's1', parentId: 't2' }] });
  assert.equal(ok.r.map.nodes.s1.parentId, 't2');
  assert.ok(!ok.r.map.nodes.t1.children.includes('s1') && ok.r.map.nodes.t2.children.includes('s1'));
  const cycle = apply(base(), { actions: [{ type: 'move_node', nodeId: 't1', parentId: 's1' }] });
  assert.equal(cycle.r.map.nodes.t1.parentId, root, 'перенос в собственную ветку отклонён');
  assert.ok(cycle.r.log.some((l) => /собственную ветку/.test(l)));
}

// 10) Связи: добавляются, дубль не создаётся, связь с собой отклоняется.
{
  const { r } = apply(base(), { actions: [
    { type: 'add_link', fromId: 's1', toId: 's3', label: 'зависит' },
    { type: 'add_link', fromId: 's3', toId: 's1' },
    { type: 'add_link', fromId: 's1', toId: 's1' },
  ] });
  assert.equal(r.map.links.length, 1, 'одна связь, дубль и петля отброшены');
  assert.equal(r.map.links[0].label, 'зависит');
}

// 11) Описание и иконки: пакетные иконки; часть с неизвестным id — в отчёте.
{
  const { r } = apply(base(), { actions: [
    { type: 'set_note', nodeId: 's1', text: 'Описание макетов' },
    { type: 'set_icons', items: [{ nodeId: 's1', icon: '🎨' }, { nodeId: 's2', icon: '💡' }, { nodeId: 'нет-такого', icon: '❓' }] },
  ] });
  assert.equal(r.map.nodes.s1.note, 'Описание макетов');
  assert.equal(r.map.nodes.s1.icon, '🎨');
  assert.equal(r.map.nodes.s2.icon, '💡');
  assert.ok(r.log.some((l) => /Иконки поставлены: 2, не удалось: 1/.test(l)), r.log.join(' | '));
}

// 12) Экраны: диаграмма, сроки, начальный экран — возвращаются вызывающей стороне.
{
  const { r } = apply(base(), { actions: [{ type: 'open_gantt' }, { type: 'open_deadlines' }, { type: 'open_home' }] });
  assert.deepEqual(r.views, ['gantt', 'deadlines', 'home']);
}

// 13) Неизвестное действие и лишние сверх лимита — считаются, не теряются молча.
{
  const many = Array.from({ length: AI_ACTION_LIMIT + 5 }, (_, i) => ({ type: 'rename', nodeId: 't1', text: `Имя ${i}` }));
  const parsed = parseActions(reply('ok', [{ type: 'unknown_op' }, ...many]));
  assert.equal(parsed.actions.length, AI_ACTION_LIMIT, 'лимит действий');
  assert.equal(parsed.dropped, 1 + 5, 'неизвестное + сверх лимита');
}

// 14) Одна транзакция: все действия ответа — одна карта на выходе (один Ctrl+Z), отчёт построчно.
{
  const { r } = apply(base(), { actions: [
    { type: 'rename', nodeId: 't1', text: 'Дизайн v2' },
    { type: 'set_status', nodeId: 's1', status: 'done' },
    { type: 'add_child_to_each', scope: 'children', nodeId: 't1', text: 'Шаг: {title}' },
  ] });
  assert.equal(r.map.nodes.t1.text, 'Дизайн v2');
  assert.equal(r.map.nodes.s1.status, 'done');
  assert.ok(r.log.length >= 3, 'строка отчёта на каждое действие');
}

// 15) Неоднозначный запрос: модель задаёт вопрос без блока — ничего не применяется.
{
  const parsed = parseActions('Какие именно задачи переименовать: «Дизайн» или «Сервер»?');
  assert.equal(parsed.actions.length, 0);
  assert.match(parsed.text, /Какие именно/);
}

// 16) Контекст карты: глубина, родитель, иконка и выделение видны модели.
{
  const map = base();
  map.nodes.s1.icon = '🎨';
  const ctx = mapContext(map, true, '2026-12-29', 24000, 's1');
  assert.match(ctx, /\[id s1\] \[глубина 3, родитель t1, иконка 🎨, выделен;/);
  assert.match(ctx, /\[id t1\] \[глубина 2, родитель rootaaaaaaaa/);
}

console.log('OK: каталог ИИ (параметрическое «каждому», перемещение, связи, описания, иконки, экраны) с отчётом; глубина ≤20; лимит узлов; удаление только по команде; одна транзакция; неоднозначное — вопросом');
