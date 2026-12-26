// 8.07 · 3.5. (8.09: служебный опрос ai/status сюда не относится — он без содержимого карты.) Галерея иконок работает без сети: темы, поиск, выбор. ИИ выбирает эмодзи только по кнопке. Иконка хранится открыто.
import { assert, calls, done, menu, ollama, owner, rows, user } from './lib-ai.mjs';
import { readFileSync } from 'node:fs';
import { device, finish, pause } from './lib-browser.mjs';
const { parseIcon } = await import('../src/collab/ai-text.ts'); assert.equal(parseIcon('Думаю, 🛠 подойдёт', ['🚀', '🛠️']), '🛠️'); assert.equal(parseIcon('нет', ['🚀']), null);
assert(!/https?:/.test(readFileSync(new URL('../src/legacy/data/mdiIcons.ts', import.meta.url), 'utf8')));
const u = await user(await owner(), 'aiicon'), d = await device(); await d.login(u); await d.create('Иконки'); await pause(2500);
const sent = []; let on = false; d.page.on('request', (r) => { const url = new URL(r.url()); if (on && /^https?:$/.test(url.protocol) && (/\/ai\/(run|warm)$/.test(url.pathname) || url.host !== new URL(d.page.url()).host)) sent.push(r.url()); }); on = true;
await menu(d, 'Этап 1', '🎨 Иконка'); await d.tid('icon-dialog'); const count = () => d.page.$$eval('[data-testid="icon-dialog"] [role="list"] button', (a) => a.length);
for (const t of ['Инженерия', '3D-печать', 'Электроника', 'Космос', 'Дизайн', 'Код', 'Тесты', 'Риски', 'Сроки']) { await d.press(t, '[data-testid="icon-dialog"]'); assert((await count()) >= 10, `${t}: ${await count()}`); }
await d.press('Все', '[data-testid="icon-dialog"]'); await d.type('[data-testid="icon-dialog"] input', 'экструдер'); await pause(200); assert.equal(await count(), 1); await d.page.screenshot({ path: '/tmp/icons.png' }); await d.press('Сопло экструдер печать', '[data-testid="icon-dialog"]'); await pause(3000);
assert.deepEqual(sent, [], 'галерея в сеть не ходит'); on = false;
const icon = async () => { const [r] = await rows('select p.document from board_projects p join board_members m on m.project_id=p.id where m.profile_id=$1 order by p.revision desc limit 1', [u.id]); return Object.values(r.document.nodes).map((n) => n.icon).filter(Boolean); };
assert.deepEqual(await icon(), ['m:printer-3d-nozzle'], 'иконка — открытое метаданное');
await d.openNode('Этап 1'); await d.press('🎨 Иконка'); await d.tap('icon-ai'); await d.tap('ai-allow'); await pause(300); await d.tap('icon-ai'); await d.wait(() => !document.querySelector('[data-testid="icon-dialog"]')); await pause(3000); assert.deepEqual(await icon(), ['🚀']);
const c = (await calls())[0]; assert.match(c.body.prompt, /^Подбери один эмодзи\/иконку из списка для узла: Этап 1\. Ответь только эмодзи\./);
await ollama({ mode: 'bad' }); await d.press('🎨 Иконка'); await d.tap('icon-ai'); await d.has('ИИ не выбрал иконку из списка');
await finish('галерея и поиск без сети, подбор с ИИ по кнопке, иконка открыта в карте', done);
