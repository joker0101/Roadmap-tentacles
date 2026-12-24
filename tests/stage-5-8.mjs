// Проверки этапа 5.8 без сервера и базы.
// Запуск: node --import ./tests/ts-resolve.mjs --test tests/stage-5-8.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { planUnion, applySync } from '../src/collab/sync-merge.ts';
import { mapBadge } from '../src/collab/map-status.ts';
import { byDeadline, dueState, dueText, isFinished } from '../src/collab/deadlines.ts';
import { mentionedIds } from '../src/collab/mentions.ts';
import * as e from '../src/collab/crypto/envelope.ts';
import { applyChanges, diffDocuments, rebase } from '../src/collab/merge.ts';
import { loadModel, normalizeModel, countTriangles, disposeModel } from '../src/collab/client/three/load-model.ts';
import * as samples from './model-samples.mjs';

// В Node нет ProgressEvent: он нужен загрузчику three.js для data:-ссылок внутри GLTF.
globalThis.ProgressEvent ??= class extends Event {};

const at = (id, updatedAt = '2026-01-01') => ({ id, updatedAt });
const union = (x) => planUnion({ local: [], server: [], trashed: [], deleted: [], known: [], ...x });

test('sync-merge: карта, которой нет на сервере, остаётся и загружается', () => {
  assert.deepEqual(union({ local: [at('a'), at('b')], server: [at('b')] }), { upload: ['a'], download: [], remove: [], orphan: [] });
});
test('sync-merge: пустой ответ сервера не стирает карты', () => {
  const plan = union({ local: [at('a'), at('b')], known: ['a', 'b'] });
  assert.deepEqual(plan.remove, []); assert.deepEqual(plan.orphan, ['a', 'b']);
});
test('sync-merge: удаляется только то, что в корзине или удалено здесь', () => {
  const plan = union({ local: [at('a'), at('b'), at('c')], server: [at('b'), at('c')], trashed: ['a'], deleted: ['b'], known: ['a', 'b', 'c'] });
  assert.deepEqual(plan.remove, ['a', 'b']); assert.deepEqual(plan.download, []);
});
test('sync-merge: правка, сделанная во время синхронизации, не теряется', () => {
  const before = { id: 'a', v: 1 }, edited = { id: 'a', v: 2 };
  const now = { maps: [edited, { id: 'новая' }], activeMapId: 'a' };
  const next = applySync(now, { put: [{ baseline: before, doc: { id: 'a', v: 9 } }, { baseline: null, doc: { id: 'z' } }], remove: [] });
  assert.deepEqual(next.maps.map((m) => m.id), ['a', 'новая', 'z']); assert.equal(next.maps[0].v, 2);
});
test('sync-merge: смена id при загрузке сохраняет правку и открытую карту', () => {
  const next = applySync({ maps: [{ id: 'old', v: 2 }], activeMapId: 'old' }, { put: [{ baseline: { id: 'old', v: 1 }, doc: { id: 'new', v: 1 } }], remove: [] });
  assert.deepEqual(next, { maps: [{ id: 'new', v: 2 }], activeMapId: 'new' });
});

test('badge-by-participants: бейдж зависит только от участников', () => {
  assert.equal(mapBadge(null), 'СВОЯ');
  assert.equal(mapBadge({ role: 'owner', memberCount: 1 }), 'СВОЯ', 'копия на сервере не делает карту общей');
  assert.equal(mapBadge({ role: 'owner', memberCount: 1, published: true, invites: 3 }), 'СВОЯ');
  assert.equal(mapBadge({ role: 'owner', memberCount: 2 }), 'ОБЩАЯ');
  assert.equal(mapBadge({ role: 'viewer', memberCount: 2 }), 'ОБЩАЯ');
});

test('cabinet-width: min(960px, 96vw), вкладки переносятся или прокручиваются', () => {
  const source = readFileSync(new URL('../src/collab/client/AccountCabinet.tsx', import.meta.url), 'utf8');
  assert.match(source, /w-\[min\(960px,96vw\)\]/); assert.doesNotMatch(source, /max-w-2xl/);
  const tabs = /data-testid="cabinet-tabs" className="([^"]+)"/.exec(source)[1];
  assert.match(tabs, /overflow-x-auto/); assert.match(tabs, /md:flex-wrap/);
});

const doc = (id) => ({ id, title: 'Секретная карта', rootId: 'r', centers: ['r'], links: [{ id: 'l', fromId: 'r', toId: 'n', label: 'тайная связь' }], updatedAt: '', createdAt: '', nodes: {
  r: { id: 'r', parentId: null, text: 'Корень', children: ['n'], status: 'none' },
  n: { id: 'n', parentId: 'r', text: 'Узел', note: 'Описание', children: [], status: 'in_progress', dueAt: '2026-12-31', assigneeId: 'u1',
    tasks: [{ id: 't1', text: 'купить порох', done: true }, { id: 't2', text: 'позвать Аню', done: false }],
    attachments: [{ id: 'a', name: 'чертёж.glb', mime: 'model/gltf-binary', size: 5, kind: 'file', dataUrl: '/api/board/projects/x/files/y', addedAt: '', fk: 'KEY', thumb: 'data:image/webp;base64,AA' }] } } });

test('задачи: тексты шифруются, статус, срок и «выполнено» открыты, round-trip точный', async () => {
  await e.cryptoReady();
  const id = randomUUID(), key = crypto.getRandomValues(new Uint8Array(32)), source = doc(id), sealed = e.sealDoc(source, key);
  const wire = JSON.stringify(sealed);
  for (const secret of ['Секретная', 'Корень', 'Описание', 'порох', 'Аню', 'чертёж', 'KEY', 'тайная', 'image/webp']) assert.ok(!wire.includes(secret), secret);
  assert.equal(e.findPlaintext(sealed), null);
  assert.equal(e.findPlaintext({ ...sealed, nodes: { ...sealed.nodes, n: { ...sealed.nodes.n, tasks: source.nodes.n.tasks } } }), 'tasks');
  const box = JSON.parse(sealed.nodes.n.tasks[0].text);
  assert.deepEqual(Object.keys(box).sort(), ['alg', 'ciphertext', 'nonce', 'v']);
  assert.equal(sealed.nodes.n.dueAt, '2026-12-31'); assert.equal(sealed.nodes.n.tasks[0].done, true); assert.equal(sealed.nodes.n.status, 'in_progress');
  assert.deepEqual(e.openDoc(sealed, [key]), source);
  assert.throws(() => e.openDoc(sealed, [crypto.getRandomValues(new Uint8Array(32))]));
});
test('задачи: двое меняют разные задачи одного узла, обе правки сходятся в шифртексте', async () => {
  await e.cryptoReady();
  const id = randomUUID(), key = crypto.getRandomValues(new Uint8Array(32)), base = doc(id);
  const edit = (fn) => { const next = structuredClone(base); fn(next.nodes.n.tasks); return diffDocuments(base, next).map((c) => e.sealChange(c, key, id)); };
  let server = e.sealDoc(base, key);
  server = applyChanges(server, edit((t) => { t[0].text = 'купить чай'; }));
  server = applyChanges(server, edit((t) => { t[1].done = true; }));
  assert.deepEqual(e.openDoc(server, [key]).nodes.n.tasks, [{ id: 't1', text: 'купить чай', done: true }, { id: 't2', text: 'позвать Аню', done: true }]);
});
test('комментарии: round-trip; чужой узел и чужой ключ не подходят', async () => {
  await e.cryptoReady();
  const key = crypto.getRandomValues(new Uint8Array(32)), sealed = e.sealString(key, 'Привет, @Аня', e.commentContext('m', 'n'));
  assert.ok(e.isSealed(sealed) && !sealed.includes('Привет'));
  assert.equal(e.openString([key], sealed, e.commentContext('m', 'n')), 'Привет, @Аня');
  assert.throws(() => e.openString([key], sealed, e.commentContext('m', 'другой')));
});
test('упоминания: полное имя, без ложных совпадений', () => {
  const people = [{ id: '1', name: 'Аня' }, { id: '2', name: 'Аня Котова' }, { id: '3', name: 'Пётр' }];
  assert.deepEqual(mentionedIds('@аня котова, глянь', people), ['2']);
  assert.deepEqual(mentionedIds('@Аня и @Пётр!', people).sort(), ['1', '3']);
  assert.deepEqual(mentionedIds('почта@Петров и @Анята', people), []);
});
test('сроки: просрочено, скоро, готово и порядок', () => {
  const day = '2026-12-23', n = (dueAt, x = {}) => ({ status: 'todo', dueAt, ...x });
  assert.equal(dueState(n('2026-12-22'), day), 'overdue'); assert.equal(dueState(n(day), day), 'soon'); assert.equal(dueState(n('2026-12-26'), day), 'soon'); assert.equal(dueState(n('2026-12-27'), day), 'later');
  assert.equal(dueState(n('2026-12-01', { status: 'done' }), day), 'done'); assert.equal(dueState(n(undefined), day), null);
  assert.ok(isFinished(n(day, { tasks: [{ done: true }] }))); assert.ok(!isFinished(n(day, { tasks: [] })));
  assert.equal(dueText('2027-01-02', day), '02.01.27');
  assert.deepEqual(byDeadline([n('2026-12-01', { status: 'done' }), n('2027-01-01'), n('2026-12-20')], day).map((x) => x.dueAt), ['2026-12-20', '2027-01-01', '2026-12-01']);
});

for (const format of ['glb', 'gltf', 'obj', 'stl', 'fbx']) test(`3d-loader: ${format} открывается из расшифрованного буфера`, async () => {
  await e.cryptoReady();
  const source = samples[format](), sealed = e.sealFile(source);
  assert.ok(e.isSealedFile(sealed.bytes)); assert.ok(!Buffer.from(sealed.bytes).includes(Buffer.from(source.slice(0, 16))));
  const model = await loadModel(`Модель.${format.toUpperCase()}`, e.openFile(sealed.bytes, sealed.key).buffer);
  assert.equal(countTriangles(model), 4);
  const size = normalizeModel(model);
  assert.ok(Math.abs(Math.max(size.x, size.y, size.z) - 2) < 1e-6);
  disposeModel(model);
});
test('3d-loader: понятные ошибки', async () => {
  await assert.rejects(loadModel('a.max', samples.obj().buffer), /не поддерживается/);
  await assert.rejects(loadModel('a.gltf', samples.gltfExternal().buffer), /GLB/);
  await assert.rejects(loadModel('a.glb', new Uint8Array([1, 2, 3]).buffer), /Не удалось прочитать/);
  await assert.rejects(loadModel('a.obj', new TextEncoder().encode('# пусто').buffer), /нет геометрии/);
});

test('nginx: политика безопасности разрешает WebAssembly (шифрование) и blob: (текстуры моделей)', async () => {
  const { readFileSync } = await import('node:fs');
  const csp = readFileSync(new URL('../deploy/nginx.conf', import.meta.url), 'utf8').match(/Content-Security-Policy "([^"]+)"/)[1];
  assert.match(csp, /script-src [^;]*'wasm-unsafe-eval'/);
  assert.match(csp, /connect-src [^;]*blob:/);
});

const doc58 = (nodes, updatedAt = '1') => ({ id: 'm', title: 'Карта', centers: [], layout: 'classic', links: [], updatedAt, nodes });
const tasks58 = (...done) => done.map((d, i) => ({ id: `t${i}`, text: `${i}`, done: d }));
test('rebase: правки, сделанные во время загрузки, ложатся на новую версию, чужие не откатываются', () => {
  const before = doc58({ a: { id: 'a', tasks: tasks58(false, false) }, b: { id: 'b', text: 'старое' } });
  const server = doc58({ a: { id: 'a', tasks: tasks58(true, false) }, b: { id: 'b', text: 'друг исправил' } }, '2');
  const mine = doc58({ a: { id: 'a', tasks: tasks58(false, true) }, b: { id: 'b', text: 'старое' }, c: { id: 'c' } });
  const next = rebase(server, before, mine);
  assert.deepEqual(next.nodes.a.tasks.map((t) => t.done), [true, true]);
  assert.equal(next.nodes.b.text, 'друг исправил'); assert.ok(next.nodes.c); assert.equal(next.updatedAt, '2');
  const now = { maps: [mine], activeMapId: 'm' };
  assert.deepEqual(applySync(now, { put: [{ baseline: before, doc: server }], remove: [] }, rebase).maps[0], next);
});
test('rebase: в споре за одно поле и при удалении остаётся то, что сделал пользователь', () => {
  const before = doc58({ a: { id: 'a', text: '1' }, b: { id: 'b', text: '1' } });
  const next = rebase(doc58({ a: { id: 'a', text: 'друг' }, b: { id: 'b', text: 'друг' } }), before, doc58({ a: { id: 'a', text: 'я' } }));
  assert.equal(next.nodes.a.text, 'я'); assert.equal(next.nodes.b, undefined);
});
