// 8.2.7 · раскладка «сверху вниз», «снизу вверх», «рыбка»: братья читаются сверху вниз в порядке списка.
import assert from 'node:assert/strict';
import { computeMindLayout } from '@/legacy/utils/mindLayout';

const build = (heads: number, kids: number) => {
  const nodes: Record<string, any> = { r: { id: 'r', parentId: null, text: 'Корень', children: [], status: 'none' } };
  for (let i = 0; i < heads; i++) {
    const h = `h${i}`; nodes[h] = { id: h, parentId: 'r', text: `Раздел ${i}`, children: [], status: 'none' }; nodes.r.children.push(h);
    for (let j = 0; j < kids; j++) { const c = `${h}c${j}`; nodes[c] = { id: c, parentId: h, text: `Пункт ${i}.${j}`, children: [], status: 'none' }; nodes[h].children.push(c); }
  }
  return nodes;
};

const modes = ['down', 'up', 'fish-right', 'fish-left'] as const;
for (const mode of modes) {
  for (const [heads, kids] of [[2, 3], [5, 3], [4, 5]] as const) {
    const nodes = build(heads, kids);
    const res: any = computeMindLayout(nodes, 'r', mode as any, {} as any);
    const pos = (id: string) => res.nodes[id];
    for (let i = 0; i < heads; i++) {
      const sibs = Array.from({ length: kids }, (_, j) => `h${i}c${j}`);
      const ys = sibs.map((id) => pos(id).y);
      const order = sibs.map((_, j) => j).sort((a, b) => ys[a] - ys[b]);
      assert.deepEqual(order, sibs.map((_, j) => j), `${mode} ${heads}x${kids}: братья раздела ${i} не по порядку сверху вниз: ${ys.map(Math.round)}`);
    }
  }
}
console.log('OK: порядок братьев в down/up/fish-right/fish-left');
