// 8.08 · 1.3 (8.2.0 этап 4Б: открывается из листа «Ещё»). Телефон: стиль-панель — нижний лист, ИИ-чат держит поле ввода в видимой области, фильтры сроков свайпаются.
import { assert, done, owner, user } from './lib-806.mjs';
import { device, finish, pause } from './lib-browser.mjs';
const u = await user(await owner(), 'tpolish'), d = await device({ phone: true }); await d.login(u); await d.create('Полировка'); await pause(600);
const closeNotices = async () => { for (let i = 0; i < 5; i++) { const b = await d.page.$('[data-testid="app-notice"] button[aria-label="Скрыть"]'); if (!b) return; await b.click(); await pause(250); } };
const H = () => d.page.evaluate(() => window.innerHeight), W = () => d.page.evaluate(() => window.innerWidth);
const box = (sel) => d.page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; });

// Стиль-панель на телефоне: нижний лист, не перекрывает верх экрана.
await closeNotices(); // серверные уведомления аккаунта (вход/устройство) висят до «Скрыть» и перекрывают низ экрана
await d.page.click('[data-testid="dock-more"]'); await d.tid('phone-more-sheet'); // 8.2.0 этап 4Б: стиль — в листе «Ещё»
await d.page.click('[data-testid="more-style"]'); await d.tid('style-panel'); await pause(300);
const sp = await box('[data-testid="style-panel"]'), h = await H(), w = await W();
assert(Math.abs(sp.bottom - h) < 2, `лист прижат к низу экрана (8.2.0 этап 4Б): ${sp.bottom} ≈ ${h}`);
assert(sp.top >= h * 0.17 && sp.height <= h * 0.82 + 1, `лист не выше 82dvh, сверху остаётся карта: top ${sp.top} из ${h}`);
assert(sp.left >= 0 && sp.right <= w, `лист в ширину экрана: ${sp.left}–${sp.right} из ${w}`);
await closeNotices(); // серверные уведомления аккаунта (вход/устройство) висят до «Скрыть» и перекрывают низ экрана
// 8.08 · п.7: лист стиля перекрывает кнопку в колонке — закрываем клавишей Escape.
await d.page.keyboard.press('Escape'); await pause(200);
if (await d.page.$('[data-testid="style-panel"]')) await d.page.click('button[title="Закрыть оформление"]').catch(() => {}); await pause(200);

// ИИ-чат: высота совпадает с видимой областью; поле ввода внутри неё.
await d.tap('ai-chat-open'); await d.tid('ai-chat'); await pause(300);
const viewH = await d.page.$eval('[data-testid="ai-chat"]', (e) => Number(e.dataset.viewH || 0));
assert(viewH > 0, 'высота видимой области учтена');
const chatBox = await box('[data-testid="ai-chat"]');
assert(Math.abs(chatBox.bottom - viewH) < 2, `чат не выходит за видимую область: ${chatBox.bottom} ≈ ${viewH}`);
const ta = await box('[aria-label="Вопрос ассистенту"]');
assert(ta.bottom <= viewH + 1, `поле ввода видно: ${ta.bottom} ≤ ${viewH}`);
await d.press('Закрыть ассистента');

// Фильтры сроков: строка прокручивается по горизонтали, а не переносится.
await d.page.keyboard.down('Control'); await d.page.keyboard.press('KeyK'); await d.page.keyboard.up('Control');
await d.tid('command-palette'); await d.page.keyboard.type('Сроки'); await d.page.keyboard.press('Enter'); await d.tid('deadline-panel');
const row = await d.page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="deadline-panel"] button')].find((x) => x.innerText.startsWith('Просрочено')); const p = b.parentElement; const cs = getComputedStyle(p); return { wrap: cs.flexWrap, overflowX: cs.overflowX, snap: cs.scrollSnapType }; });
assert.equal(row.wrap, 'nowrap', 'фильтры в одну строку');
assert.equal(row.overflowX, 'auto', 'строка фильтров прокручивается');
assert.ok(row.snap.includes('x'), 'прокрутка с привязкой к чипам');

await finish('телефон: стиль-панель — нижний лист, чат в видимой области, фильтры сроков свайпаются', done);
