// 8.2.0 этап 5. Панель «Сервер»: одна строка GPU из nvidia-smi («Загрузка GPU % · выделено used / total»),
// отдельная строка веса модели ИИ (Ollama size_vram). Без данных nvidia-smi — честный фолбэк без процента и нулей.
// Браузерной строки ANGLE и абзаца про Docker/NVIDIA в панели нет. Модель выгружена — строки веса нет.
import { assert, done, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'gpustat'), d = await device();
await d.login(u); await d.create('Видеопамять'); await pause(1200);

const openServer = async () => {
  if (await d.page.$('[data-testid="gpu-line"]')) return;
  await d.page.click('button[aria-label^="Сервер:"]'); await pause(300);
};
const text = (sel) => d.page.evaluate((s) => document.querySelector(s)?.textContent ?? null, sel);
const bodyText = () => d.page.evaluate(() => document.body.innerText);
const json = (url) => d.page.evaluate(async (x) => (await fetch(x, { credentials: 'same-origin', cache: 'no-store' })).json(), url);

// Модель загружена (19,8 ГБ): статус отдаёт vramUsed; отдельная строка показывает «18.4 ГБ».
await ollama({ vram: 19_800_000_000 });
const status = await json('/api/board/ai/status');
assert.equal(status.vramUsed, 19_800_000_000, 'vramUsed должен быть size_vram из /api/ps');
await openServer();
await d.page.waitForFunction(() => document.querySelector('[data-testid="server-vram"]')?.textContent?.includes('18.4 ГБ'), { polling: 200, timeout: 15000 });
assert.ok((await text('[data-testid="server-vram"]')).includes('Модель ИИ в VRAM'), 'строка веса подписана «Модель ИИ в VRAM»');

// Строка GPU: данные сервера (nvidia-smi) или честный фолбэк.
const snap = await json('/api/board/system');
const gpuLine = await text('[data-testid="gpu-line"]');
assert.ok(gpuLine, 'строка GPU есть всегда');
if (snap.gpu) {
  assert.ok(/Загрузка GPU (\d+%|нет данных) · выделено \d+\.\d ГБ \/ \d+\.\d ГБ/.test(gpuLine), `строка GPU: ${gpuLine}`);
} else {
  assert.ok(gpuLine.includes('nvidia-smi на сервере недоступен'), `фолбэк без GPU: ${gpuLine}`);
  assert.ok(!gpuLine.includes('%') && !/0[.,]0 ГБ/.test(gpuLine), `фолбэк без процента и нулей: ${gpuLine}`);
}
const body = await bodyText();
assert.ok(!body.includes('ANGLE') && !body.includes('Браузер:'), 'браузерной строки GPU в панели нет');
assert.ok(!body.includes('Загрузку GPU видно серверу'), 'абзаца про Docker/NVIDIA в панели нет');
assert.equal((body.match(/VRAM/g) || []).length, 1, 'VRAM выведен один раз, без дубля');

// Модель выгружена: vramUsed = null, строки веса нет (ничего, а не «0 ГБ»). Строка GPU остаётся.
await ollama({ vram: null });
await d.page.waitForFunction(() => !document.querySelector('[data-testid="server-vram"]'), { polling: 300, timeout: 20000 });
const after = await json('/api/board/ai/status');
assert.equal(after.vramUsed, null, 'после выгрузки vramUsed должен быть null');
assert.ok(await text('[data-testid="gpu-line"]'), 'строка GPU остаётся после выгрузки модели');

await finish('панель «Сервер»: одна строка GPU (или честный фолбэк), отдельная строка веса модели, без ANGLE и абзаца про Docker, без дубля VRAM', done);
