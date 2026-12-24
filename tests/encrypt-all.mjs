// 2 и 5. После «Зашифровать» в базе и на диске нет открытого текста. Данные открываются ключами участников.
import { assert, browser, core, done, encryptServer, env, makeKeys, owner, plainMap, randomUUID, recoveryKey, rows, seal, sealedMap, user } from './lib-805.mjs';
const S = 'СЕКРЕТ-8-05';
const o = await owner();
const plain = !(await o.go('keys/encrypt-server')).encryptedAt;
await recoveryKey(o);
if (!(await o.go('keys')).keys) await makeKeys(o, 'owner-pass');
const guest = await user(o, 'late', { keys: false }); // ещё не создал ключей
let map, group;
if (plain) {
  map = await plainMap(o, `${S} карта`, { node: `${S} узел`, note: `${S} заметка`, task: `${S} задача` });
  await o.go(`projects/${map.id}/comments`, { nodeId: 'r', text: `${S} комментарий` });
  group = await o.go('chat/groups', { title: `${S} чат`, isPublic: false, memberIds: [guest.id] });
  await o.go(`chat/groups/${group.id}/messages`, { text: `${S} сообщение` });
  await guest.go('support', { subject: `${S} тема`, text: `${S} обращение` });
}
const state = await encryptServer(o);
assert.equal(state.counts.maps, state.counts.mapsSealed); assert.equal(state.counts.chats, state.counts.chatsSealed);
assert.equal((await browser().go('keys/status')).activated, true);
const tables = (await rows("select table_name t from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")).map((r) => r.t);
for (const t of tables) assert.equal((await rows(`select count(*)::int n from "${t}" x where x::text like $1`, [`%${S}%`]))[0].n, 0, `открытый текст в ${t}`);
// Новое тоже только шифртекстом.
await o.go('projects', { title: 'открытая', template: 'empty' }, 428);
await o.go('import', { maps: [(await sealedMap(o, 'x')).doc].map((d) => ({ ...d, id: randomUUID() })) }, 428);
await o.go('chat/groups', { title: 'открытый' }, 428);
if (group) {
  await o.go(`chat/groups/${group.id}/messages`, { text: 'открыто', keyVersion: 1 }, 400);
  // Гость входит впервые: ключи, которые держал сервер, переходят к нему.
  const pair = await makeKeys(guest, guest.password);
  const { grants } = await guest.go('chat/keys'), g = grants.find((x) => x.groupId === group.id);
  assert(g, 'ключ чата выдан'); const key = await core.openSealed(pair.publicKey, pair.privateKey, g.wrapped);
  const [m] = (await guest.go(`chat/groups/${group.id}/messages`)).messages;
  assert.equal(seal.openMessage(m, [key]).text, `${S} сообщение`);
  assert.equal((await rows("select count(*)::int n from board_dialog_keys where user_id=$1 and wrapped_key like 'srv:%'", [guest.id]))[0].n, 0);
  // Участника убрали: ключ меняется, новое сообщение он открыть не может.
  assert.equal((await o.del(`chat/groups/${group.id}/members/${guest.id}`)).rotate, true);
  await guest.go(`chat/groups/${group.id}/messages`, undefined, 403);
  const mine = await o.go('keys'), mapGrant = mine.grants.find((x) => x.projectId === map.id);
  assert(mapGrant); const [c] = await rows('select text from board_comments where project_id=$1', [map.id]);
  assert(env.isSealed(c.text));
}
await done('открытого текста в базе нет, открытое создать нельзя, участник получает ключи при первом входе, отзыв требует нового ключа.');
