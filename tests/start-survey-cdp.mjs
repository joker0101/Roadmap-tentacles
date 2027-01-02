// 8.2.7 п.6 · кнопка «Пройти анкету» на стартовом экране рядом со входом: окно анкеты поверх страницы (портал в body).
import assert from 'node:assert/strict';
import { device, finish, pause, site } from './lib-browser.mjs';

const d = await device({ viewport: { width: 1400, height: 900 } }); const page = d.page;
await page.goto(site, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="start-survey"]', { visible: true, timeout: 15000 });
const box = await page.$eval('[data-testid="start-survey"]', (b) => { const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; });
assert.ok(box.w > 0, 'кнопка видна');
await page.click('[data-testid="start-survey"]'); await pause(600);
const overlay = await page.evaluate(() => {
  const m = document.querySelector('[data-testid="survey-modal"]'); if (!m) return null;
  const r = m.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + 20);
  return { inBody: m.closest('body') === document.body, topInside: !!top && m.contains(top) };
});
assert.ok(overlay, 'окно анкеты открылось');
assert.ok(overlay.inBody, 'окно анкеты смонтировано в body, а не внутри стартового экрана');
assert.ok(overlay.topInside, 'окно анкеты поверх страницы');
await finish('стартовый экран: «Пройти анкету» открывает окно поверх страницы');
