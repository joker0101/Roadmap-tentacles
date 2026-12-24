// 8.06 · 1.1. Название и центр карты — одно и то же, откуда бы их ни изменили.
import { assert, core, done, env, owner, rows, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const { renameMap, repairTitle, tieTitle } = await import('../src/collab/rename.ts');
const m = { id: 'x', title: 'А', rootId: 'r', nodes: { r: { id: 'r', text: 'А', children: [] }, n: { id: 'n', text: 'Б', children: [] } }, updatedAt: '1' };
const center = tieTitle(m, { ...m, nodes: { ...m.nodes, r: { ...m.nodes.r, text: 'Новый\nцентр' } } });
assert.equal(center.title, 'Новый центр'); assert.equal(center.nodes.r.text, 'Новый\nцентр');
assert.equal(renameMap(m, 'Имя').nodes.r.text, 'Имя'); assert.equal(renameMap(m, '  '), m);
assert.equal(tieTitle(m, { ...m, nodes: { ...m.nodes, n: { ...m.nodes.n, text: 'В' } } }).title, 'А');
assert.equal(repairTitle({ ...m, title: 'Старое' }).title, 'А');

const o = await owner(), u = await user(o, 'rename');
const pc = await device(), phone = await device({ phone: true });
await pc.login(u); await phone.login(u);
await pc.create('Первое имя'); await phone.card('Первое имя');
await pc.editNode('Первое имя', 'Имя из центра');
await pc.wait(() => document.title.startsWith('Имя из центра'));
await pc.home(); await pc.card('Имя из центра'); await phone.card('Имя из центра');
await pc.reload(); await pc.card('Имя из центра');
assert(!(await pc.text()).includes('Первое имя'));

// Стартовый экран → центр.
const rename = async (d, from, to) => { await d.press(`Переименовать карту ${from}`); await d.type('[role="alertdialog"] input', to); await d.press('Сохранить', '[role="alertdialog"]'); };
await rename(phone, 'Имя из центра', 'Имя с телефона');
await pc.card('Имя с телефона'); await pc.openCard('Имя с телефона');
await pc.onMap('Имя с телефона');
// Список слева, карта открыта.
await pc.menu(); await rename(pc, 'Имя с телефона', 'Имя из списка'); await phone.card('Имя из списка');
await pc.wait(() => document.title.startsWith('Имя из списка')); await pc.onMap('Имя из списка');
// Кабинет.
await phone.tap('account-chip'); await phone.press('Мои карты'); await rename(phone, 'Имя из списка', 'Имя из кабинета');
await pc.wait(() => document.title.startsWith('Имя из кабинета'));

// На сервере название карты, заголовок документа и центр зашифрованы и совпадают; операция одна.
await pause(500);
const [{ id }] = (await u.go('directory')).projects.filter((p) => p.role === 'owner'), p = await u.go(`projects/${id}`);
const g = (await u.go('keys')).grants.find((x) => x.projectId === id), key = await core.openSealed(await core.fromB64((await u.go('keys')).keys.publicKey), u.pair.privateKey, g.wrapped);
const [row] = await rows('select title, document, revision from board_projects where id=$1', [id]);
assert(env.isSealed(row.title)); assert.equal(env.openString([key], row.title, env.titleContext(id)), 'Имя из кабинета');
const doc = env.openDoc({ ...row.document, id }, [key]); assert.equal(doc.title, 'Имя из кабинета'); assert.equal(doc.nodes[doc.rootId].text, 'Имя из кабинета');
assert.equal(p.revision, 5, 'четыре переименования — четыре новых версии');
await finish('название и центр совпадают: из центра, со стартового экрана, из списка и кабинета, на двух устройствах и после F5', done);
