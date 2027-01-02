// 8.2.6 §1, пункт 1 (сценарий владельца): в ИИ-чате «добавь подзадачи» на 100 штук к корню карты.
// Открытая и зашифрованная карты. Проверяем: ответы сервера без 400/409, баннера синхронизации нет,
// после F5 все 100 подзадач на месте. Мок Ollama отвечает действием add_subtasks (tests/ollama-mock.mjs).
import { assert, done, ollama, owner, user, forget } from './lib-ai.mjs';
import { plainMap, sealedMap } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const N = 100;
const list = Array.from({ length: N }, (_, i) => String(i + 1)).join(' ');
const results = [];

for (const mode of ['open', 'sealed']) {
  await ollama({ down: false, mode: 'normal', delay: 0 });
  await forget();
  const o = await owner();
  const u = await user(o, `hundred-${mode}`);
  const title = `Развитие ИИ ${mode}`;
  if (mode === 'open') await plainMap(u, title, { node: 'Развитие ИИ' });
  else await sealedMap(u, title, { node: 'Развитие ИИ' });

  const d = await device();
  const badResponses = [];
  d.page.on('response', (r) => { if (r.url().includes('/projects/') && r.request().method() === 'PATCH' && r.status() >= 400) badResponses.push(`${r.status()} ${r.url().slice(-60)}`); });
  await d.login(u); await pause(1000); await d.openCard(title); await pause(1500);
  await d.openNode('Развитие ИИ');

  await d.tap('ai-chat-open');
  // Режим «О выбранном»: ассистент знает, к какому узлу добавлять (корень выбран выше).
  // Кнопка появляется после открытия панели и может перерисоваться: кликаем, пока режим не включится.
  for (let i = 0; i < 20; i += 1) {
    const pressed = await d.page.evaluate(() => document.querySelector('[data-testid="ai-about-selected"]')?.getAttribute('aria-pressed'));
    if (pressed === 'true') break;
    const btn = await d.page.$('[data-testid="ai-about-selected"]');
    if (btn) await btn.click().catch(() => {});
    await pause(250);
  }
  assert.equal(await d.page.evaluate(() => document.querySelector('[data-testid="ai-about-selected"]')?.getAttribute('aria-pressed')), 'true', 'режим «О выбранном» включён');
  const before = await d.page.evaluate(() => document.querySelectorAll('[data-testid="ai-assistant"]').length);
  await d.type('[data-testid="ai-chat"] form textarea', `добавь подзадачи ${list}`);
  await d.page.keyboard.press('Enter');
  await d.page.waitForFunction((n) => document.querySelectorAll('[data-testid="ai-assistant"]').length > n && !document.querySelector('[data-testid="ai-live"]'), { polling: 200, timeout: 30000 }, before);
  const reply = await d.page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-assistant"]')].at(-1)?.innerText ?? '');
  console.log('REPLY ' + JSON.stringify(reply.slice(0, 300)));
  await d.has(`Добавлено подзадач: ${N}`);

  // Ждём исход синхронизации: баннер появился или сервер принял.
  await pause(9000);
  const banner = await d.page.evaluate(() => { const b = document.querySelector('[data-testid="sync-banner"]'); return b ? { kind: b.dataset.kind, text: b.innerText } : null; });
  await d.press('Закрыть ассистента');
  assert.equal(banner, null, `[${mode}] баннер синхронизации: ${JSON.stringify(banner)}`);
  assert.deepEqual(badResponses, [], `[${mode}] ответы сервера с ошибкой: ${badResponses.join('; ')}`);

  await d.openNode('Развитие ИИ');
  await d.reload(); await pause(1500);
  if (await d.page.$('[data-testid="start-screen"]')) await d.openCard(title);
  await d.openNode('Развитие ИИ');
  const after = (await d.page.$$eval('[data-node-text]', (a) => a.map((e) => e.getAttribute('data-node-text')))).filter((t) => /^(Подзадача|\d+$)/.test(t));
  assert.equal(after.length, N, `[${mode}] после F5 подзадач ${after.length} из ${N}`);
  assert.ok(after.includes('1') || after.includes('Подзадача 1'), `[${mode}] нет первой подзадачи`);
  results.push(`${mode}: 100 подзадач, баннера нет, ошибок сервера нет, после F5 на месте`);
}

await finish(`«создай 100 подзадач» в чате (открытая и зашифрованная карта): баннера нет, ответов 400/409 нет, после F5 все ${N} на месте — ${results.join('; ')}`, done);
