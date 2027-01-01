// 8.2.6 §7 · CDP: музыка на стартовом экране и в редакторе. Звук не идёт до первого взаимодействия,
// AudioContext не создаётся до жеста, настройки сохраняются после перезагрузки, пилюля — в редакторе.
import assert from 'node:assert/strict';
import { device, finish, pause, site } from './lib-browser.mjs';

const d = await device({ viewport: { width: 1400, height: 900 } });
const page = d.page;
// Счётчик созданных AudioContext — до любых скриптов приложения.
await page.evaluateOnNewDocument(() => {
  window.__acCount = 0;
  const Orig = window.AudioContext;
  if (Orig) {
    window.AudioContext = class extends Orig { constructor(...a) { super(...a); window.__acCount += 1; } };
  }
});
await page.goto(site, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="music-start"]', { visible: true, polling: 200 });

const startState = () => page.$eval('[data-testid="music-start"]', (el) => el.dataset.playing);
assert.equal(await startState(), '0', 'до жеста музыка не звучит');
assert.equal(await page.evaluate(() => window.__acCount), 0, 'AudioContext не создан до жеста');
assert.ok(await page.evaluate(() => document.body.innerText.includes('интеллектуальное звуковое сопровождение')), 'подпись на стартовом экране');

// Первое взаимодействие: спокойная музыка запускается.
await page.mouse.click(700, 400);
await page.waitForFunction(() => document.querySelector('[data-testid="music-start"]')?.dataset.playing === '1', { polling: 200, timeout: 8000 });
assert.ok(await page.evaluate(() => window.__acCount) >= 1, 'AudioContext создан после жеста');

// Выключение кнопкой.
await page.click('[data-testid="music-start"] button');
await page.waitForFunction(() => document.querySelector('[data-testid="music-start"]')?.dataset.playing === '0', { polling: 200, timeout: 5000 });

// Настройки сохраняются: пресет «Рабочая» и выключенная музыка переживают перезагрузку.
const saved = await page.evaluate(() => localStorage.getItem('tentacles-music-v1'));
assert.ok(saved && JSON.parse(saved).on === false, 'выключение сохранено');
await page.evaluate(() => localStorage.setItem('tentacles-music-v1', JSON.stringify({ on: true, preset: 'work', volume: 0.5 })));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="music-start"]', { visible: true, polling: 200 });
await page.mouse.click(700, 400);
await page.waitForFunction(() => document.querySelector('[data-testid="music-start"]')?.dataset.playing === '1', { polling: 200, timeout: 8000 });

// Открыть новую карту — в редакторе есть пилюля музыки.
await d.tap('create-custom-map-card');
await page.waitForSelector('form button[type="submit"]', { visible: true, timeout: 8000 });
await page.evaluate(() => document.querySelector('form button[type="submit"]').click());
const pill = await page.waitForSelector('[data-testid="music-pill"]', { visible: true, timeout: 15000 });
{
  assert.equal(await page.$eval('[data-testid="music-pill"]', (el) => el.dataset.playing), '1', 'в редакторе музыка продолжает звучать');
  // Пресеты: меню → «Спокойная».
  await page.click('[data-testid="music-pill"] button[aria-label="Пресеты музыки"]');
  await page.waitForSelector('[role="menuitemradio"]', { visible: true });
  await page.evaluate(() => [...document.querySelectorAll('[role="menuitemradio"]')].find((b) => b.innerText.includes('Спокойная')).click());
  const preset = await page.evaluate(() => JSON.parse(localStorage.getItem('tentacles-music-v1')).preset);
  assert.equal(preset, 'calm', 'пресет сохраняется');
  // Пьеса отображается в пилюле: тональность и темп (не название прежнего трека).
  assert.ok(await page.evaluate(() => /уд\/мин/.test(document.body.innerText)), 'подпись пьесы с темпом');
}

await finish('музыка: старт после жеста, AudioContext лениво, выключение, настройки сохраняются');
