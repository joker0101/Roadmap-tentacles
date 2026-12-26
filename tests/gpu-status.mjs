// 8.09 П7. Видеопамять модели: /api/ps → vramUsed в статусе ИИ → «VRAM: X.X ГБ» в панели сервера; выгрузка модели — строки нет.
import { assert, done, ollama, owner, user } from './lib-ai.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const u = await user(await owner(), 'gpustat'), d = await device();
await d.login(u); await d.create('Видеопамять'); await pause(1200);

const openServer = async () => {
  if (await d.page.$('[data-testid="server-vram"]')) return;
  await d.page.click('button[aria-label^="Сервер:"]'); await pause(300);
};
const vramText = () => d.page.evaluate(() => document.querySelector('[data-testid="server-vram"]')?.textContent ?? null);

// Модель загружена (19,8 ГБ): статус отдаёт vramUsed, панель показывает «VRAM: 18.4 ГБ».
await ollama({ vram: 19_800_000_000 });
const status = await d.page.evaluate(async () => (await fetch('/api/board/ai/status', { credentials: 'same-origin' })).json());
assert.equal(typeof status.vramUsed, 'number', `vramUsed не число: ${JSON.stringify(status)}`);
assert.equal(status.vramUsed, 19_800_000_000, 'vramUsed должен быть size_vram из /api/ps');
await openServer();
await d.page.waitForFunction(() => document.querySelector('[data-testid="server-vram"]')?.textContent?.includes('VRAM:'), { polling: 200, timeout: 15000 });
assert.ok((await vramText()).includes('VRAM: 18.4 ГБ'), `неверная подпись: ${await vramText()}`);

// Модель выгружена: vramUsed = null, строки в панели нет (ничего, а не «0 ГБ»).
await ollama({ vram: null });
await d.page.waitForFunction(() => !document.querySelector('[data-testid="server-vram"]'), { polling: 300, timeout: 20000 });
const after = await d.page.evaluate(async () => (await fetch('/api/board/ai/status', { credentials: 'same-origin' })).json());
assert.equal(after.vramUsed, null, 'после выгрузки vramUsed должен быть null');

await finish('VRAM из /api/ps показывается в панели сервера как X.X ГБ; без загруженной модели строки нет', done);
