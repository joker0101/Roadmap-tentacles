// 8.08 (п.8). Аудит оверлеев на 390×844, 820×1180, 1180×820:
// контрол не выходит за viewport; контрол не перекрыт другим элементом; тач-цель ≥ 44×44;
// модалки прокручиваются; сроки, заметка, стиль-панель и чат не перекрывают друг друга.
import { assert, done, owner, user } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const SIZES = [
  { name: 'телефон 390×844', width: 390, height: 844 },
  { name: 'планшет 820×1180', width: 820, height: 1180 },
  { name: 'ландшафт 1180×820', width: 1180, height: 820 },
];
const MIN = 44;
const TOUCH_SEL = 'button, input, textarea, select, a[href], [role="button"], [role="tab"], [role="switch"], [role="checkbox"]';

const u = await user(await owner(), 'mobileaudit');
const report = [];
const problems = [];

for (const s of SIZES) {
  const d = await device({ phone: true, viewport: { width: s.width, height: s.height, isMobile: true, hasTouch: true } });
  const p = d.page;
  await d.login(u); await d.create(`Аудит ${s.width}`); await pause(1000);
  await p.waitForSelector('[data-testid="top-panel"]', { timeout: 20000 });
  // Серверные уведомления аккаунта (вход с нового устройства) закрываем, чтобы не мешали замерам.
  for (let i = 0; i < 5; i++) { const b = await p.$('[data-testid="app-notice"] button[aria-label="Скрыть"]'); if (!b) break; await b.click(); await pause(250); }

  // Проверка одного корня (оверлея): рамка в viewport, контролы не перекрыты, тач-цели, прокрутка.
  const check = (label, rootSel) => p.evaluate((rootSel, MIN, TOUCH_SEL) => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const root = document.querySelector(rootSel);
    if (!root) return { label: null };
    const rr = root.getBoundingClientRect();
    const out = [];
    const rootBox = { x: rr.x, y: rr.y, r: rr.right, b: rr.bottom };
    if (rr.x < -0.5 || rr.right > vw + 0.5 || rr.y < -0.5 || rr.bottom > vh + 0.5) out.push(`рамка вне экрана: ${Math.round(rr.x)},${Math.round(rr.y)}–${Math.round(rr.right)},${Math.round(rr.bottom)}`);
    const rootVisible = (r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
    let scrollable = null;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (el.scrollHeight > el.clientHeight + 2 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY)) { scrollable = el; break; }
    }
    for (const el of root.querySelectorAll(TOUCH_SEL)) {
      const r = el.getBoundingClientRect();
      if (!rootVisible(r) || el.getClientRects().length === 0) continue;
      // Элемент внутри прокручиваемой области и уже прокручен из видимой части — пропускаем.
      // Элемент, обрезанный прокручиваемым предком (внутри оверлея), не на экране: его проверит прокрутка.
      let clipped = false;
      for (let a = el.parentElement; a && root.contains(a); a = a.parentElement) {
        const oy = getComputedStyle(a).overflowY;
        const ox = getComputedStyle(a).overflowX;
        const scrolls = (a.scrollHeight > a.clientHeight + 2 && ['auto', 'scroll', 'hidden'].includes(oy)) || (a.scrollWidth > a.clientWidth + 2 && ['auto', 'scroll', 'hidden'].includes(ox));
        if (scrolls) {
          const c = a.getBoundingClientRect();
          const mx = r.left + r.width / 2, my = r.top + r.height / 2;
          if (my < c.top || my > c.bottom || mx < c.left || mx > c.right) { clipped = true; break; }
        }
      }
      if (clipped) continue;
      const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.tagName).trim().slice(0, 40);
      // Частично за краем экрана — элемент прокручивается; проверяем только полностью видимые.
      const inside = r.left >= -0.5 && r.right <= vw + 0.5 && r.top >= -0.5 && r.bottom <= vh + 0.5;
      if (!inside) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      if (hit && !(hit === el || el.contains(hit) || hit.contains(el))) {
        const cov = hit.closest('[data-testid]')?.getAttribute('data-testid') || hit.tagName;
        if (!el.disabled) out.push(`«${name}» перекрыт: ${cov}`);
      }
      if (r.width < MIN || r.height < MIN) out.push(`мала «${name}» ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return { label: null, rootBox, issues: out, scrollable: scrollable ? { tag: scrollable.tagName, sel: scrollable.getAttribute('data-testid') || scrollable.className.toString().slice(0, 40) } : null, vw, vh };
  }, rootSel, MIN, TOUCH_SEL).then((res) => ({ ...res, label }));

  const open = {
    deadlines: async () => { if (await p.$('[data-testid="deadline-panel"]')) return; await p.evaluate(() => document.querySelector('button[aria-label="Сроки"]').click()); await p.waitForSelector('[data-testid="deadline-panel"]').catch(async (e) => { await p.screenshot({ path: `/tmp/audit-dl-${s.width}.png` }); throw e; }); await pause(350); },
    note: async () => { if (await p.$('[data-testid="note-popover"]')) return;
      const at = await d.nodeAt('Этап 1');
      await p.mouse.click(at.x, at.y); await pause(400);
      await p.evaluate(() => document.querySelector('button[title="Добавить заметку"], button[title="Открыть заметку"]').click());
      await p.waitForSelector('[data-testid="note-popover"]').catch(async (e) => { await p.screenshot({ path: `/tmp/audit-note-${s.width}.png` }); throw e; }); await pause(350);
    },
    style: async () => { if (await p.$('[data-testid="style-panel"]')) return; await p.evaluate(() => document.querySelector('button[aria-label="Стили и оформление карты"]').click()); await p.waitForSelector('[data-testid="style-panel"]'); await pause(350); },
    chat: async () => { if (await p.$('[data-testid="chat-drawer"]')) return; await p.evaluate(() => document.querySelector('[data-testid="chat-toggle-button"]').click()); await p.waitForSelector('[data-testid="chat-drawer"]'); await pause(350); },
  };
  // Чат на телефоне может стартовать открытым и закрывает экран: закрываем перед замерами.
  const closeChat = async () => { if (await p.$('[data-testid="chat-drawer"]')) { await p.evaluate(() => document.querySelector('[data-testid="chat-toggle-button"]')?.click()); await pause(400); } };
  await closeChat();
  const closeAll = async () => { await p.keyboard.press('Escape'); await pause(200); await p.keyboard.press('Escape'); await pause(250); await closeChat(); if (await p.$('[data-testid="deadline-panel"]')) { await p.evaluate(() => document.querySelector('button[aria-label^="Сроки"]').click()); await pause(300); } };
  const rootOf = { deadlines: '[data-testid="deadline-panel"]', note: '[data-testid="note-popover"]', style: '[data-testid="style-panel"]', chat: '[data-testid="chat-drawer"]', column: '[data-testid="top-panel"]' };
  const overlapOf = (a, b) => a && b && a.x < b.r - 1 && b.x < a.r - 1 && a.y < b.b - 1 && b.y < a.b - 1;

  // 8.09 · П1: индикатор сервера виден внутри колонки инструментов (на телефоне тоже).
  {
    const ss = await p.evaluate(() => { const b = document.querySelector('[aria-label^="Сервер:"]'); if (!b) return null; const r = b.getBoundingClientRect(); const cs = getComputedStyle(b.parentElement); return { w: r.width, h: r.height, inCol: !!b.closest('[data-testid="top-panel"]'), shown: cs.display !== 'none' && r.width > 0 }; });
    if (!ss || !ss.shown || !ss.inCol) problems.push(`${s.name} · индикатор сервера не виден в колонке: ${JSON.stringify(ss)}`);
    else report.push({ size: s.name, serverStatus: `${Math.round(ss.w)}×${Math.round(ss.h)}` });
  }

  // Колонка инструментов (только телефон-портрет; на других размерах она display: contents).
  const colBox = await p.evaluate((sel) => { const e = document.querySelector(sel); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom, w: r.width }; }, rootOf.column);
  report.push({ size: s.name, column: colBox.w > 0 ? `${Math.round(colBox.w)}px` : '—' });

  const results = [];
  for (const name of ['deadlines', 'note', 'style', 'chat']) {
    await open[name]();
    const r = await check(name, rootOf[name]);
    results.push(r);
    // Прокрутка: в прокручиваемой области содержимое действительно сдвигается.
    const scr = await p.evaluate((sel) => {
      const root = document.querySelector(sel);
      if (!root) return null;
      const el = [root, ...root.querySelectorAll('*')].find((e) => e.scrollHeight > e.clientHeight + 2 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowY));
      if (!el) return { scrollable: false };
      const dbgId = `${el.tagName}.${String(el.className).slice(0, 50)} sh=${el.scrollHeight} ch=${el.clientHeight} st=${el.scrollTop}`;
      const before = el.scrollTop;
      el.scrollTop += 160;
      const down = el.scrollTop;
      el.scrollTop = before;
      el.scrollTop -= 160;
      const up = el.scrollTop;
      el.scrollTop = before;
      // Содержимое сдвигается хотя бы в одну сторону (если уже в конце — вверх).
      return { scrollable: true, moved: down !== before || up !== before, dbgId };
    }, rootOf[name]);
    if (scr && scr.scrollable && !scr.moved) problems.push(`${s.name} · ${name}: прокрутка не работает (${scr.dbgId})`);
    if (scr) report.push({ size: s.name, overlay: name, scroll: scr.scrollable ? 'да' : 'не нужна' });
    await closeAll();
  }

  // Прокрутка модалок: если есть прокручиваемая область, она реально прокручивается.
  // (проверка на открытом сроке/заметке, где контент может быть длинным)
  for (const r of results) {
    if (!r.label) continue;
    if (r.issues.length) problems.push(...r.issues.map((x) => `${s.name} · ${r.label}: ${x}`));
  }

  // Пересечения оверлеев: сроки+заметка, сроки+стиль, заметка+стиль, сроки+колонка (телефон).
  // Чат — полноэкранная шторка (намеренно поверх всего), в пересечения не входит; проверяется отдельно.
  const pairs = [['deadlines', 'note'], ['deadlines', 'style'], ['note', 'style']];
  for (const [a, b] of pairs) {
    await open[a](); await open[b]().catch(() => {});
    const boxes = await p.evaluate((A, B) => { const f = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom }; }; return { a: f(A), b: f(B) }; }, rootOf[a], rootOf[b]);
    if (boxes.a && boxes.b && overlapOf(boxes.a, boxes.b)) problems.push(`${s.name} · ${a} и ${b} перекрываются`);
    await closeAll();
  }

  // 8.09 · П1: контекстное меню узла (долгое нажатие) и панель выделения (редактор узла, Ctrl+A).
  {
    // Узел на холсте, не под колонкой инструментов: берём первый крупный узел, видимый и не закрытый UI.
    const at = await p.evaluate(() => {
      const ui = 'button, [data-testid="top-panel"], [data-testid="node-toolbar"]';
      for (const g of document.querySelectorAll('[data-node-id]')) {
        const r = (g.querySelector('rect:not(.node-halo)') ?? g).getBoundingClientRect();
        if (r.width < 40 || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) continue;
        // Точка у левого края узла: центр занят подписью (касание подписи приложение не трогает).
        const x = r.left + 6, y = r.top + r.height / 2;
        const e = document.elementFromPoint(x, y);
        if (e && !e.closest(ui) && !e.closest('[data-node-label], foreignObject')) return { x, y };
      }
      return null;
    });
    if (!at) { problems.push(`${s.name} · нет узла на холсте для долгого нажатия`); }
    else await d.longPress(at.x, at.y); await pause(300);
    if (await p.$('[data-testid="context-menu"]')) {
      const r = await check('context-menu', '[data-testid="context-menu"]');
      problems.push(...r.issues.map((x) => `${s.name} · context-menu: ${x}`));
    } else problems.push(`${s.name} · context-menu не открылся по долгому нажатию`);
    await closeAll();
  }
  {
    const at = await p.evaluate(() => {
      const ui = 'button, [data-testid="top-panel"], [data-testid="node-toolbar"]';
      for (const g of document.querySelectorAll('[data-node-id]')) {
        const r = (g.querySelector('rect:not(.node-halo)') ?? g).getBoundingClientRect();
        if (r.width < 40 || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) continue;
        // Точка у левого края узла: центр занят подписью (касание подписи приложение не трогает).
        const x = r.left + 6, y = r.top + r.height / 2;
        const e = document.elementFromPoint(x, y);
        if (e && !e.closest(ui) && !e.closest('[data-node-label], foreignObject')) return { x, y };
      }
      return null;
    });
    if (!at) problems.push(`${s.name} · нет узла на холсте для редактора`);
    if (at) await p.mouse.click(at.x, at.y, { count: 2 }); await pause(350);
    if (await p.$('[data-testid="node-editor"]')) {
      await p.keyboard.down('Control'); await p.keyboard.press('KeyA'); await p.keyboard.up('Control'); await pause(350);
      if (await p.$('[data-testid="selection-toolbar"]')) {
        const r = await check('selection-toolbar', '[data-testid="selection-toolbar"]');
        problems.push(...r.issues.map((x) => `${s.name} · selection-toolbar: ${x}`));
      } else problems.push(`${s.name} · панель выделения не появилась`);
    } else problems.push(`${s.name} · редактор узла не открылся двойным нажатием`);
    await closeAll();
  }
  // Колонка инструментов против сроков (телефон).
  await open.deadlines();
  const colNow = await p.evaluate((C, D) => { const c = document.querySelector(C); const dd = document.querySelector(D); if (!c || !dd || getComputedStyle(c).position !== 'fixed') return null; const a = c.getBoundingClientRect(), b = dd.getBoundingClientRect(); return { a: { x: a.x, y: a.y, r: a.right, b: a.bottom }, b: { x: b.x, y: b.y, r: b.right, b: b.bottom } }; }, rootOf.column, rootOf.deadlines);
  if (colNow && overlapOf(colNow.a, colNow.b)) problems.push(`${s.name} · колонка инструментов и сроки перекрываются`);
  await closeAll();

  await d.page.close().catch(() => {});
}

console.log(JSON.stringify(report));
if (problems.length) console.log(`ПРОБЛЕМЫ (${problems.length}):\n- ${problems.slice(0, 60).join('\n- ')}`);
assert.equal(problems.length, 0, `найдено проблем: ${problems.length}`);
await finish('оверлеи на 390×844, 820×1180, 1180×820: в экране, не перекрыты, тач-цели ≥44, не перекрывают друг друга', done);
