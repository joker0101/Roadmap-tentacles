// 8.2.6 приёмка §1 (браузер, мок-ИИ): «создай 100 задач» в чате.
// A) прозовый ответ → один повтор → блок → 100 создано и синхронизировано;
// B) битый JSON → отчёт о блоке → повтор → 100 создано;
// C) прозовый ответ и на повторе → честное сообщение, без кнопки создания из прозы, ничего не создано.
// После F5 — то, что видно в карте, совпадает с тем, что написано в чате.
import { assert, calls, done, ollama, owner, user } from './lib-ai.mjs';
import { plainMap } from './lib-805.mjs';
import { device, finish, pause } from './lib-browser.mjs';

const N = 100;
const list = Array.from({ length: N }, (_, i) => String(i + 1)).join(' ');
const report = [];
const o = await owner();
const u = await user(o, 'create-retry');

async function scenario(mode, title, expect) {
  await ollama({ down: false, mode: 'normal', delay: 0 });
  await plainMap(u, title, { node: 'Развитие ИИ' });
  const d = await device();
  const badResponses = [];
  d.page.on('response', (r) => { if (r.url().includes('/projects/') && r.request().method() === 'PATCH' && r.status() >= 400) badResponses.push(`${r.status()}`); });
  await d.login(u); await pause(1000); await d.openCard(title); await pause(1500);
  await d.openNode('Развитие ИИ');
  await ollama({ down: false, mode, delay: 0 });
  const c0 = (await calls()).length;

  await d.tap('ai-chat-open');
  await d.page.waitForSelector('[data-testid="ai-about-selected"]', { timeout: 15000 });
  for (let i = 0; i < 20; i += 1) {
    const pressed = await d.page.evaluate(() => document.querySelector('[data-testid="ai-about-selected"]')?.getAttribute('aria-pressed'));
    if (pressed === 'true') break;
    const btn = await d.page.$('[data-testid="ai-about-selected"]');
    if (btn) await btn.click().catch(() => {});
    await pause(250);
  }
  const before = await d.page.evaluate(() => document.querySelectorAll('[data-testid="ai-assistant"]').length);
  await d.type('[data-testid="ai-chat"] form textarea', `создай ${N} задач: ${list}`);
  await d.page.keyboard.press('Enter');
  await d.page.waitForFunction((n) => document.querySelectorAll('[data-testid="ai-assistant"]').length > n && !document.querySelector('[data-testid="ai-live"]'), { polling: 200, timeout: 60000 }, before);
  // Итоговый ответ: либо отчёт о созданном, либо честное сообщение.
  await d.page.waitForFunction(() => /Добавлено подзадач|Не получилось создать задачи/.test(document.body.innerText), { polling: 300, timeout: 60000 });
  const reply = await d.page.evaluate(() => [...document.querySelectorAll('[data-testid="ai-assistant"]')].at(-1)?.innerText ?? '');
  const offerButton = await d.page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.innerText.includes('Создать задачи из всего')));
  const calls1 = (await calls()).length - c0;
  await pause(8000);
  const banner = await d.page.evaluate(() => Boolean(document.querySelector('[data-testid="sync-banner"]')));
  await d.press('Закрыть ассистента');
  assert.equal(banner, false, `[${mode}] баннер синхронизации`);
  assert.deepEqual(badResponses, [], `[${mode}] ответы сервера с ошибкой: ${badResponses.join(',')}`);
  assert.equal(calls1, expect.calls, `[${mode}] обращений к модели: ${calls1}, нужно ${expect.calls}`);
  expect.reply.forEach((t) => assert.ok(reply.includes(t), `[${mode}] в ответе нет «${t}»: ${reply.slice(0, 200)}`));
  assert.equal(offerButton, expect.offer, `[${mode}] кнопка «Создать задачи из всего» ${offerButton ? 'есть' : 'нет'}`);

  await d.reload(); await pause(1500);
  if (await d.page.$('[data-testid="start-screen"]')) await d.openCard(title);
  await d.openNode('Развитие ИИ');
  const texts = await d.page.$$eval('[data-node-text]', (a) => a.map((e) => e.getAttribute('data-node-text')));
  const made = texts.filter((t) => /^Задача \d+$/.test(t)).length;
  const meta = texts.filter((t) => /Я подготовил|Подготовить площадку|Вы правы|Понял/.test(t)).length;
  assert.equal(made, expect.made, `[${mode}] после F5 задач «Задача N»: ${made}, нужно ${expect.made}`);
  assert.equal(meta, 0, `[${mode}] рассуждения попали в карту`);
  report.push(`${mode}: обращений ${calls1}, после F5 создано ${made}`);
  await d.close?.();
}

await scenario('prose-retry', 'Повтор после прозы', { calls: 2, reply: ['Добавлено подзадач: 100'], offer: false, made: N });
await scenario('broken-first', 'Битый JSON', { calls: 2, reply: ['Добавлено подзадач: 100', 'Не распознано блоков действий: 1'], offer: false, made: N });
await scenario('prose-always', 'Прозовый без исхода', { calls: 2, reply: ['Не получилось создать задачи'], offer: false, made: 0 });

await finish(`«создай 100 задач» в чате: проза → повтор → 100 созданы; битый JSON → отчёт и повтор; без исхода — честное сообщение, без кнопки из прозы, ничего не создано. ${report.join('; ')}`, done);
