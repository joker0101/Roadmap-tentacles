// 8.2.6 §1, пункт 4: связи от ИИ-графа. Только с причиной, между ветками, без дублей и предок–потомок.
// Ручная связь из чата по явной просьбе сохраняется; существующие связи карты не трогаем.
import assert from 'node:assert/strict';
const { attachGraphReport } = await import('../src/legacy/utils/aiBuild.ts');
const { parseProject } = await import('../src/collab/ai-text.ts');
const { applyAiActions } = await import('../src/legacy/utils/aiActions.ts');

const root = 'rootaaaaaaaa';
const mapOf = () => ({
  id: 'm1', title: 'Т', rootId: root, layout: 'balanced', updatedAt: new Date().toISOString(), links: [],
  nodes: {
    [root]: { id: root, parentId: null, text: 'Центр', children: ['a', 'b'], status: 'none' },
    a: { id: 'a', parentId: root, text: 'Ветка A', children: ['a1'], status: 'none' },
    a1: { id: 'a1', parentId: 'a', text: 'A1', children: [], status: 'none' },
    b: { id: 'b', parentId: root, text: 'Ветка B', children: [], status: 'none' },
  },
});
const item = (id, text, children = []) => ({ id, text, days: null, icon: undefined, note: undefined, tasks: [], children });

// 1) Граф ИИ: из восьми связей остаются только легитимные.
{
  const graph = {
    roots: [item('x', 'Задача X', [item('x1', 'Подзадача X1')]), item('y', 'Задача Y')],
    links: [
      { from: 'x', to: 'x1', label: 'причина' },        // предок–потомок: дерево уже связывает
      { from: 'x', to: 'y' },                             // без причины
      { from: 'x', to: 'y', label: 'зависит от' },        // легитимная
      { from: 'y', to: 'x', label: 'дубль' },             // дубль в обратном направлении
      { from: 'x', to: 'x', label: 'сама себя' },         // самоссылка
      { from: 'x', to: 'ghost', label: 'нет узла' },      // отсутствующий узел
      { from: 'x1', to: 'y', label: 'связь веток' },      // разные ветки: допустима
    ],
  };
  const { map } = attachGraphReport(mapOf(), root, graph);
  const kept = map.links.map((l) => [l.label, Object.values(map.nodes).find((n) => n.id === l.fromId)?.text, Object.values(map.nodes).find((n) => n.id === l.toId)?.text]);
  assert.equal(map.links.length, 2, `остаются 2 связи, есть ${map.links.length}: ${JSON.stringify(kept)}`);
  assert.ok(map.links.every((l) => l.label), 'у каждой связи есть причина');
  assert.ok(kept.some(([l]) => l === 'зависит от'), 'легитимная связь на месте');
  assert.ok(kept.some(([l]) => l === 'связь веток'), 'связь между ветками на месте');
}

// 2) Парсер сохраняет причину связи и отсекает самоссылки.
{
  const raw = JSON.stringify({ nodes: [{ id: 'c', text: 'Центр' }, { id: 'a', text: 'A' }, { id: 'b', text: 'B' }],
    links: [{ from: 'a', to: 'b', label: '  зависит   от  ' }, { from: 'a', to: 'a', label: 'self' }, { from: 'a', to: 'b' }] });
  const g = parseProject(raw);
  assert.ok(g, 'граф распознан');
  const withLabel = g.links.find((l) => l.label === 'зависит от');
  assert.ok(withLabel, `причина сохранилась и нормализована: ${JSON.stringify(g.links)}`);
  assert.equal(g.links.some((l) => l.from === l.to), false, 'самоссылок нет');
}

// 3) Ручная связь из чата: несвязанные — работает; предок–потомок — «уже связаны деревом»; повтор — «уже есть».
{
  const base = mapOf();
  const link = applyAiActions(base, [{ type: 'add_link', fromId: 'a', toId: 'b', label: 'поставки' }], null, () => true);
  assert.equal(link.map.links.length, 1, 'ручная связь между ветками создаётся');
  const tree = applyAiActions(base, [{ type: 'add_link', fromId: 'a', toId: 'a1' }], null, () => true);
  assert.equal(tree.map.links.length, 0, 'предок–потомок не плодит линию');
  assert.ok(tree.log.some((s) => s.includes('уже связаны деревом')), `в отчёте причина: ${tree.log.join(' | ')}`);
  const again = applyAiActions(link.map, [{ type: 'add_link', fromId: 'b', toId: 'a' }], null, () => true);
  assert.equal(again.map.links.length, 1, 'повтор в обратном направлении не создаёт вторую линию');
}

// 4) Существующие связи карты не удаляются и не переписываются.
{
  const base = mapOf();
  base.links = [{ id: 'keep', fromId: 'a', toId: 'a1', label: 'старая' }];
  const { map } = attachGraphReport(base, root, { roots: [item('y', 'Новая')], links: [{ from: 'y', to: 'y', label: 'x' }] });
  assert.deepEqual(map.links, base.links, 'старая связь на месте без изменений');
}

console.log('OK: связи ИИ — только с причиной, между ветками, без дублей и предок–потомок; ручная связь по просьбе работает; существующие связи не трогаем');
