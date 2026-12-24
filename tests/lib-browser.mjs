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
export async function device({ phone = false } = {}) {
  const ctx = await chrome.createBrowserContext(), page = await ctx.newPage();
  await page.setViewport(phone ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1400, height: 900 });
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
    async home() { await d.menu(); await d.press('Начальный экран и пресеты…'); await d.tid('start-screen'); },
    async menu() { await page.click('button[title="Переключить или создать карту"]'); await pause(150); },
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
  return d;
}
export async function finish(text, done) {
  assert.deepEqual(errors, [], 'на странице не было ошибок');
  await chrome.close();
  if (done) await done(text); else console.log(`OK: ${text}`);
  process.exit(0);
}
