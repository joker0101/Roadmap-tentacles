// Настоящий браузер для тестов 8.06. Нужны puppeteer-core и Chromium, в проект они не входят:
//   BROWSER_MODULES=/путь/к/node_modules CHROME_PATH=/путь/к/chromium node tests/<имя>.mjs http://127.0.0.1:8080
// Адрес — через nginx (или другой прокси, который передаёт /realtime), иначе WebSocket не пойдёт.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const dir = process.env.BROWSER_MODULES;
if (!dir || !process.env.CHROME_PATH) { console.log('ПРОПУЩЕНО: нужен браузер, задайте BROWSER_MODULES и CHROME_PATH.'); process.exit(0); }
const puppeteer = createRequire(join(dir, 'x.js'))('puppeteer-core');
export const site = (process.argv[2] || 'http://127.0.0.1:8080').replace(/\/$/, '');
const chrome = await (puppeteer.default ?? puppeteer).launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-prefers-reduced-motion'] });
export const errors = [];
export const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Отдельное устройство: свои cookie, кэш карт и ключи. */
export async function device({ phone = false, viewport = null, userAgent = null } = {}) {
  const ctx = await chrome.createBrowserContext(), page = await ctx.newPage();
  if (userAgent) await page.setUserAgent(userAgent);
  await page.setViewport(viewport ?? (phone ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1400, height: 900 }));
  page.on('pageerror', (e) => { errors.push(e.message); console.log('ОШИБКА СТРАНИЦЫ:', e.message); });
  page.setDefaultTimeout(20_000);
  await page.goto(site);
  await page.waitForSelector('[data-testid="start-screen"]', { polling: 200 });
  const d = {
    page, ctx,
    wait: (fn, ...args) => page.waitForFunction(fn, { polling: 200 }, ...args),
    has: (text) => page.waitForFunction((t) => document.body.innerText.includes(t), { polling: 200 }, text).catch(async (e) => { await page.screenshot({ path: '/tmp/fail.png' }); throw new Error(`на странице нет «${text}»`, { cause: e }); }),
    text: () => page.evaluate(() => document.body.innerText),
    /** Нажать на кнопку по тексту или подписи. */
    async press(name, within = 'body') {
      await d.expandTop();
      await page.waitForFunction((n, w) => { const all = [...document.querySelectorAll(`${w} button, ${w} [role=menuitem]`)]; return all.some((b) => !b.disabled && b.offsetParent !== null && (b.innerText.trim() === n || b.getAttribute('aria-label') === n)); }, { polling: 200 }, name, within).catch(() => { throw new Error(`нет кнопки «${name}»`); });
      await page.evaluate((n, w) => { [...document.querySelectorAll(`${w} button, ${w} [role=menuitem]`)].find((b) => !b.disabled && b.offsetParent !== null && (b.innerText.trim() === n || b.getAttribute('aria-label') === n)).click(); }, name, within);
      await pause(120);
    },
    async type(selector, value) { const el = await page.waitForSelector(selector, { visible: true }); await el.focus(); await el.evaluate((e) => e.select()); await page.keyboard.type(value); },
    tid: (id) => page.waitForSelector(`[data-testid="${id}"]`, { visible: true, polling: 200 }),
    /** Нажать на элемент по data-testid, даже если его прикрыло уведомление. */
    tap: async (id) => { await d.tid(id); await page.evaluate((i) => document.querySelector(`[data-testid="${i}"]`).click(), id); await pause(250); },
    async login(u) {
      await d.tap('account-chip');
      await d.type('input[autocomplete="username"]', u.login);
      await d.type('input[autocomplete="current-password"]', u.password);
      await page.keyboard.press('Enter');
      await d.tid('cabinet-tabs').catch(async (e) => { await page.screenshot({ path: '/tmp/fail.png' }); throw e; });
      await page.keyboard.press('Escape');
      await pause(700);
    },
    /** Новая карта со стартового экрана, как это делает человек. */
    async create(title) {
      await d.tap('create-custom-map-card');
      await d.type('[role="dialog"] input[type="text"], form input[type="text"]', title);
      await d.tap('confirm-create-custom-map');
      await d.wait((t) => document.title.startsWith(t), title);
      await pause(400);
    },
    /** 8.10: на телефоне в портрете верхняя панель свёрнута в кнопку — раскрываем её, как это сделал бы человек. */
    async expandTop() {
      const btn = await page.$('[aria-label="Развернуть панель инструментов"]');
      if (btn && await btn.isIntersectingViewport().catch(() => false)) { await btn.click(); await pause(350); }
    },
    async home() { await d.menu(); await d.press('Начальный экран и пресеты…'); await d.tid('start-screen'); },
    async menu() { await d.expandTop(); await page.click('button[title="Переключить или создать карту"]'); await pause(150); },
    async reload() { await page.reload(); await page.waitForSelector('[data-testid="start-screen"], button[title="Переключить или создать карту"]', { polling: 200 }); await pause(900); },
    /** Текст есть на карте. Перенос строк внутри узла не важен. */
    onMap: (text) => d.wait((t) => [...document.querySelectorAll('svg text, svg g, foreignObject *')].some((e) => e.textContent.replace(/\s/g, '') === t), text.replace(/\s/g, '')).catch(async () => { await page.screenshot({ path: '/tmp/fail.png' }); throw new Error(`на карте нет «${text}»`); }),
    /** Дождаться карточки на стартовом экране. */
    card: (title) => d.wait((t) => [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].some((c) => c.innerText.includes(t)), title).catch(async () => { await page.screenshot({ path: '/tmp/fail.png' }); throw new Error(`нет карточки «${title}»`); }),
    openCard: (title) => page.evaluate((t) => { [...document.querySelectorAll('[data-testid^="own-map-card"], [data-testid^="shared-map-card"]')].find((c) => c.innerText.includes(t)).querySelector('button.block').click(); }, title),
    /** Записать новый текст узла: щелчок, F2, ввод, Enter. */
    async editNode(text, next) {
      const at = await page.evaluate((t) => { const el = [...document.querySelectorAll('svg text, svg tspan, svg g, foreignObject *')].filter((e) => e.textContent.replace(/\s/g, '') === t.replace(/\s/g, '')).sort((a, b) => a.children.length - b.children.length)[0]; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, text);
      assert.ok(at, `на карте нет узла «${text}»`);
      await page.mouse.click(at.x, at.y); await pause(450);
      await page.keyboard.press('F2'); await pause(200);
      await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
      await page.keyboard.type(next); await page.keyboard.press('Enter'); await pause(300);
    },
    /** Открыть карточку узла через меню. */
    async openNode(text) {
      const at = await d.selectNode(text);
      const open = await page.evaluate((t) => Boolean(document.querySelector('[data-testid="node-tasks"]')) && [...document.querySelectorAll('p[title]')].some((p) => p.title === t), text);
      if (!open) { await page.mouse.click(at.x, at.y, { button: 'right' }); await pause(200); await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^(Добавить|Открыть) заметку$/.test(b.innerText.trim())).click()); }
      await d.tid('node-tasks'); await pause(200);
    },
    async selectNode(text) {
      const at = await page.evaluate((t) => { const el = [...document.querySelectorAll('svg text, svg tspan, svg g, foreignObject *')].filter((e) => e.textContent.replace(/\s/g, '') === t.replace(/\s/g, '')).sort((a, b) => a.children.length - b.children.length)[0]; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, text);
      assert.ok(at, `на карте нет узла «${text}»`);
      await page.mouse.click(at.x, at.y); await pause(450);
      return at;
    },
  };
  const cdp = await page.createCDPSession();
  /** 8.08: касания, как их шлёт телефон (через CDP). points = [{x, y, id?}]. */
  d.touch = async (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: Math.round(p.x), y: Math.round(p.y), id: p.id ?? i + 1, radiusX: 4, radiusY: 4, force: 1 })) });
  d.tapAt = async (x, y, hold = 30) => { await d.touch('touchStart', [{ x, y }]); await pause(hold); await d.touch('touchEnd', []); await pause(120); };
  /** Долгое нажатие: hold мс на точке. */
  d.longPress = async (x, y, hold = 650) => { await d.touch('touchStart', [{ x, y }]); await pause(hold); await d.touch('touchEnd', []); await pause(250); };
  d.dragTouch = async (x0, y0, x1, y1, steps = 12, stepMs = 16) => {
    await d.touch('touchStart', [{ x: x0, y: y0 }]);
    for (let i = 1; i <= steps; i++) { await d.touch('touchMove', [{ x: x0 + (x1 - x0) * i / steps, y: y0 + (y1 - y0) * i / steps }]); await pause(stepMs); }
  };
  /** Центр узла на экране. */
  d.nodeAt = async (text) => {
    const at = await page.evaluate((t) => { const el = [...document.querySelectorAll('[data-node-id]')].find((g) => g.dataset.nodeText.replace(/\s/g, '') === t.replace(/\s/g, '')); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, left: r.left, top: r.top }; }, text);
    assert.ok(at, `на карте нет узла «${text}»`);
    return at;
  };
  /** Масштаб камеры в долях единицы: та же цифра, что на кнопке «NN%». */
  d.zoom = () => page.evaluate(() => { const b = document.querySelector('button[title="Сбросить масштаб до 100%"]'); const n = parseFloat(b?.innerText ?? ''); return Number.isFinite(n) ? n / 100 : null; });
  d.size = (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom }; }, sel);
  return d;
}
export async function finish(text, done) {
  assert.deepEqual(errors, [], 'на странице не было ошибок');
  await chrome.close();
  if (done) await done(text); else console.log(`OK: ${text}`);
  process.exit(0);
}
