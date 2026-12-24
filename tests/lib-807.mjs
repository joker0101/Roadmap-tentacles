// Общее для браузерных тестов 8.07: шаблон со стартового экрана, живая карта на двух устройствах.
import { pause } from './lib-browser.mjs';
export * from './lib-806.mjs';
/** Карта из карточки шаблона. */
export async function fromTemplate(d, id, dates = false) {
  await d.tid('start-screen');
  if (dates) await d.tap('template-dates');
  await d.tap(`preset-card-${id}`);
  await d.tid('project-summary'); await pause(1200);
}
/** Кольца на карте: { 'Название узла': '0/2' | null }. */
export const rings = (d) => d.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-layer="nodes"] > [data-node-id]')].map((g) => [g.dataset.nodeText, g.querySelector('[data-ring]')?.dataset.ring ?? null])));
export const center = (d) => d.page.evaluate(() => ({ percent: Number(document.querySelector('[role="progressbar"][aria-label="Готовность проекта"]').getAttribute('aria-valuenow')), count: document.querySelector('[data-testid="summary-count"]').textContent, title: document.querySelector('[data-testid="summary-count"]').parentElement.title }));
export const nodeBox = (d, text) => d.page.evaluate((t) => { const g = [...document.querySelectorAll('[data-layer="nodes"] > [data-node-id]')].find((x) => x.dataset.nodeText === t); if (!g) return null; const r = g.querySelector('text').getBoundingClientRect(), m = document.querySelector('[data-layer="nodes"]').getScreenCTM(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, wx: (r.x + r.width / 2 - m.e) / m.a, wy: (r.y + r.height / 2 - m.f) / m.d }; }, text);
