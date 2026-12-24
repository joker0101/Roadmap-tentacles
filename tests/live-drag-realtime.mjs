// 8.07 · 1.5. Второй участник видит узел в движении, до отпускания, и без рывка назад после.
import { assert, done, nodeBox, owner, rows, user } from './lib-807.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'drag'), a = await device(); await a.login(u); await a.create('Перенос'); await pause(2500);
const b = await device(); await b.login(u); await b.card('Перенос'); await b.openCard('Перенос'); await b.wait(() => document.querySelector('[data-layer="nodes"]')); await b.onMap('Этап 1'); await pause(2500);
const sent = []; const cdp = await a.page.createCDPSession(); await cdp.send('Network.enable'); cdp.on('Network.webSocketFrameSent', (e) => { const m = JSON.parse(e.response.payloadData); if (m.drag) sent.push({ at: Date.now(), text: e.response.payloadData, drag: m.drag }); });
const from = await nodeBox(a, 'Этап 1'), start = await nodeBox(b, 'Этап 1'); let local = 0;
await a.page.mouse.move(from.x, from.y); await a.page.mouse.down();
const seen = [];
for (let i = 1; i <= 20; i++) { await a.page.mouse.move(from.x + i * 5, from.y + i * 8); await pause(35); if (i % 4 === 0) { seen.push(await nodeBox(b, 'Этап 1')); local = (await nodeBox(a, 'Этап 1')).wy - from.wy; } }
assert(local > 60, `у себя узел едет сразу: ${local}`);
const ys = seen.map((p) => Math.round(p.wy - start.wy)); console.log('  видно у второго:', ys.join(' → '));
assert(ys.at(-1) > 60, 'узел едет до отпускания'); assert(ys.filter((y, i) => i && y > ys[i - 1] + 3).length >= 3, 'движение, а не один прыжок');
const [before] = await rows('select max(revision) revision from board_projects p join board_members m on m.project_id=p.id where m.profile_id=$1', [u.id]);
assert(sent.length >= 8); assert(sent.every((s) => !/Этап|Перенос/.test(s.text)), 'в пакете только сдвиг'); const gaps = sent.slice(1).map((s, i) => s.at - sent[i].at).sort((x, y) => x - y); assert(gaps[gaps.length >> 1] >= 28 && gaps[gaps.length >> 1] <= 110, `шаг ${gaps[gaps.length >> 1]} мс`);
await a.page.mouse.up(); const track = []; for (let i = 0; i < 40; i++) { track.push((await nodeBox(b, 'Этап 1')).wy - start.wy); await pause(100); }
const own = (await nodeBox(a, 'Этап 1')).wy; const last = (await nodeBox(b, 'Этап 1')).wy;
assert(Math.min(...track) > 50, `после отпускания узел не прыгает назад: ${Math.min(...track)}`); assert(Math.abs(own - last) < 3, `итог совпал: ${own} / ${last}`);
const [after] = await rows('select max(revision) revision from board_projects p join board_members m on m.project_id=p.id where m.profile_id=$1', [u.id]); assert.equal(Number(after.revision), Number(before.revision) + 1, 'в базу уходит одна правка');
// Esc: перенос отменён, у второго узел возвращается.
const c = await nodeBox(a, 'Этап 2'), c0 = await nodeBox(b, 'Этап 2'); await a.page.mouse.move(c.x, c.y); await a.page.mouse.down(); for (let i = 1; i < 12; i++) { await a.page.mouse.move(c.x - i * 6, c.y + i * 8); await pause(40); }
await pause(250); assert((await nodeBox(b, 'Этап 2')).wy - c0.wy > 40); await a.page.keyboard.press('Escape'); await a.page.mouse.up(); await pause(700); assert(Math.abs((await nodeBox(b, 'Этап 2')).wy - c0.wy) < 2, 'отмена видна и второму');
await finish('перетаскивание видно второму участнику в движении, итог сохраняется одной правкой', done);
