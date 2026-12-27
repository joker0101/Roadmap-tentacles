// 8.2.0 этап 3. Предел глубины 20 уровней (корень — уровень 1): addChildNode не создаёт ветку под узлом последнего уровня,
// ИИ-граф обрезается по глубине с отчётом, цикл в parentId не виснет, старая копия обрезается под серверные лимиты.
import { registerHooks } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { strict as assert } from 'node:assert';
import ts from 'typescript';

const SRC = resolvePath(process.cwd(), 'src');
// Алиас «@/» как у сборщика, исходники .ts без расширения.
registerHooks({
  resolve(spec, ctx, next) {
    let s = spec;
    if (spec.startsWith('@/')) s = pathToFileURL(resolvePath(SRC, spec.slice(2))).href;
    else if (/^\.{1,2}\//.test(spec) && ctx.parentURL) s = new URL(spec, ctx.parentURL).href;
    try { return next(s, ctx); } catch { return next(`${s}.ts`, ctx); }
  },
  // Исходники транспилируются как сборщиком: импорты типов без «type» стираются.
  load(url, ctx, next) {
    if (!url.endsWith('.ts')) return next(url, ctx);
    const source = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      fileName: url, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    return { format: 'module', source, shortCircuit: true };
  },
});

const { MAX_DEPTH } = await import('../src/legacy/types/mindmap.ts');
const { addChildNode, canAddChild, getNodeDepth, getNodeLevel } = await import('../src/legacy/utils/mindOps.ts');
const { attachGraphReport } = await import('../src/legacy/utils/aiBuild.ts');
const { fitToServerLimits } = await import('../src/collab/limits.ts');

const base = () => ({ id: 'm1', title: 'Карта', rootId: 'r', layout: 'balanced', links: [], updatedAt: new Date().toISOString(),
  nodes: { r: { id: 'r', parentId: null, text: 'Корень', children: [], status: 'none' } } });
/** Цепочка от корня до уровня `level` (корень — уровень 1). Возвращает карту и id последнего узла. */
function chain(level) {
  let map = base(), last = 'r';
  while (getNodeLevel(map.nodes, last) < level) {
    const made = addChildNode(map, last, { text: `Ур ${getNodeLevel(map.nodes, last) + 1}` });
    assert.notEqual(made.map, map, 'цепочка должна расти до заданного уровня');
    map = made.map; last = made.newId;
  }
  return { map, last };
}

assert.equal(MAX_DEPTH, 20, 'предел: 20 уровней');

// 1. Цепочка «+» упирается на 20-м уровне: дальше addChildNode возвращает карту без изменений.
{
  const { map, last } = chain(MAX_DEPTH);
  assert.equal(getNodeLevel(map.nodes, last), 20);
  assert.equal(canAddChild(map.nodes, last), false, 'на 20-м уровне ветки не создаются');
  const again = addChildNode(map, last, { text: 'Лишняя' });
  assert.equal(again.map, map, 'карта не меняется на пределе');
  // Под 19-м уровнем ещё можно создать узел 20-го.
  const parent19 = map.nodes[last].parentId;
  assert.equal(canAddChild(map.nodes, parent19), true);
}

// 2. Глубина: корень 0, уровень = глубина + 1; цикл в parentId не виснет.
{
  const { map, last } = chain(5);
  assert.equal(getNodeDepth(map.nodes, last), 4);
  const cyc = { a: { id: 'a', parentId: 'b', text: 'a', children: [], status: 'none' }, b: { id: 'b', parentId: 'a', text: 'b', children: [], status: 'none' } };
  assert.ok(getNodeDepth(cyc, 'a') <= 2, 'цикл останавливает подъём');
}

// 3. ИИ-граф глубже предела обрезается по глубине; отчёт считает срезанные узлы.
{
  const { map, last } = chain(18); // последний узел — уровень 18, под ним ещё два уровня (19 и 20)
  // Цепочка из 5 уровней: 19 и 20 создаются, 21–23 обрезаются (3 узла).
  const graph = { roots: [{ id: 'x', text: 'X', days: null, tasks: [], children: [{ id: 'y', text: 'Y', days: null, tasks: [], children: [{ id: 'z', text: 'Z', days: null, tasks: [], children: [{ id: 'w', text: 'W', days: null, tasks: [], children: [{ id: 'v', text: 'V', days: null, tasks: [], children: [] }] }] }] }] }], links: [] };
  const res = attachGraphReport(map, last, graph);
  assert.equal(res.cut, 3, `обрезано по глубине: ${res.cut}`);
  assert.equal(Object.keys(res.map.nodes).length - Object.keys(map.nodes).length, 2, 'созданы два уровня до предела');
  for (const id of Object.keys(res.map.nodes)) assert.ok(getNodeLevel(res.map.nodes, id) <= MAX_DEPTH, `узел ${id} глубже предела`);
}

// 4. Старая копия: длинные тексты обрезаются под серверные лимиты, короткая — без изменений.
{
  const long = 'д'.repeat(500);
  const doc = base();
  doc.title = 'н'.repeat(200);
  doc.nodes.r.text = 'т'.repeat(700);
  doc.nodes.r.tasks = [{ id: 't1', text: long, done: false }];
  doc.nodes.r.note = 'п'.repeat(15000);
  const fit = fitToServerLimits(doc);
  assert.equal(fit.changed, true);
  assert.equal(fit.doc.title.length, 120);
  assert.equal(fit.doc.nodes.r.text.length, 600);
  assert.equal(fit.doc.nodes.r.tasks[0].text.length, 400);
  assert.equal(fit.doc.nodes.r.note.length, 14000);
  const clean = fitToServerLimits(base());
  assert.equal(clean.changed, false, 'короткая копия не меняется');
}

console.log(`OK: предел ${MAX_DEPTH} уровней, отчёт обрезки ИИ-графа, цикл parentId безопасен, старая копия обрезана под серверные лимиты`);
