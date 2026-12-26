// Общее для тестов ИИ. Сервер запущен с OLLAMA_URL=http://127.0.0.1:11435, рядом работает tests/ollama-mock.mjs.
export * from './lib-807.mjs';
const mock = process.env.OLLAMA_MOCK || 'http://127.0.0.1:11435';
export const calls = () => fetch(`${mock}/__calls`).then((r) => r.json());
export const forget = () => Promise.all([fetch(`${mock}/__calls`, { method: 'DELETE' }), fetch(`${mock}/__warm`, { method: 'DELETE' })]);
export const warms = () => fetch(`${mock}/__warm`).then((r) => r.json());
export const ollama = (state) => fetch(`${mock}/__set`, { method: 'POST', body: JSON.stringify(state) });
await ollama({ down: false, mode: 'normal', delay: 0 }).catch(() => { console.log('ПРОПУЩЕНО: запустите node tests/ollama-mock.mjs 11435 и сервер с OLLAMA_URL=http://127.0.0.1:11435.'); process.exit(0); });
await forget();
/** Пункт меню узла. */
export async function menu(d, node, item) {
  const at = await d.selectNode(node); await d.page.mouse.click(at.x, at.y, { button: 'right' }); await new Promise((r) => setTimeout(r, 250)); await d.press(item);
}
export const nodes = (d) => d.page.evaluate(() => [...document.querySelectorAll('[data-layer="nodes"] > [data-node-id]')].map((g) => g.dataset.nodeText));
