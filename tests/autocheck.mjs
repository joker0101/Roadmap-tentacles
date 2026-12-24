// 10.2. Подсветка: сверка ответов 5–8 с данными после ввода ключа. Терпит опечатки, не верит общим словам.
import { assert, askSupport, desk, done, env, core, openView, owner, recoveryKey, sealedMap, ticketOf, user } from './lib-805.mjs';
const { autoCheck, collectDeskData } = desk;
const o = await owner(), key = await recoveryKey(o), u = await user(o, 'checker');
await sealedMap(u, 'Ремонт квартиры на Мира', { node: 'Кухня и плита', task: 'Купить плитку в ванную' });
await askSupport(u, key, { map: 'ремонт кварттры мира', task: 'купить плитку', node: 'гараж', file: 'pdf' });
const t = await ticketOf(o, u), v = await openView(o, key, t.id), data = await o.go(`keys/tickets/${t.id}/data`);
const keys = {}; for (const g of data.grants) keys[g.projectId] = await core.openSealed(v.publicKey, v.privateKey, g.wrapped).catch(() => null);
const docs = data.maps.filter((m) => keys[m.id]).map((m) => env.openDoc({ ...m.document, id: m.id }, [keys[m.id]]));
docs[0].nodes.r.attachments = [{ name: 'смета-март.pdf', mime: 'application/pdf' }]; // вложения сверяются по имени и типу
const r = autoCheck(v.answers, collectDeskData(docs));
assert.equal(r.map.ok, true, JSON.stringify(r.map)); assert.equal(r.map.value, 'Ремонт квартиры на Мира');
assert.equal(r.task.ok, true); assert.equal(r.node.ok, false); assert.equal(r.file.ok, true);
assert.equal(autoCheck({ map: 'план' }, { map: ['План запуска большого проекта'], task: [], node: [], file: [] }).map.ok, false, 'одно общее слово не доказательство');
assert.equal(autoCheck({}, collectDeskData(docs)).map, null);
await o.post(`keys/tickets/${t.id}/close`);
await done('сверка находит совпадения с опечатками и не верит общим словам.');
