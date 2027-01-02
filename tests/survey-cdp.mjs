// 8.2.7 · анкета в браузере: окно показывается один раз (флаг устройства), закрытие без отправки,
// повторный вход кнопкой в кабинете «Поддержка», валидация, благодарность с открыткой (inline SVG, без картинок).
import assert from 'node:assert/strict';
import { device, finish, pause, site } from './lib-browser.mjs';

const base = site.replace(/\/$/, '');
const code = process.env.WORKSPACE_SETUP_CODE;
const uniq = Date.now().toString(36);

// Вход через API: куки сессии переносим в браузер. Владелец создаёт приглашение, пользователь регистрируется.
async function api(path, { method = 'GET', body, cookie = '' } = {}) {
  const res = await fetch(`${base}/api/board/${path}`, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { Cookie: cookie, 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
  });
  const set = res.headers.get('set-cookie');
  const data = (res.headers.get('content-type') ?? '').includes('application/json') ? await res.json() : null;
  assert.ok(res.ok, `${method} ${path}: ${res.status} ${JSON.stringify(data)?.slice(0, 200)}`);
  return { data, cookie: set ? set.split(';')[0] : '' };
}
const ownerLogin = await api('auth/owner', { method: 'POST', body: { code } });
let ownerCookie = '';
if (ownerLogin.data?.needsRegistration) {
  const r = await api('auth/register', { method: 'POST', body: { login: `owner${uniq}`, name: 'Владелец', password: 'owner-pass', secretQuestion: 'Питомец', secretAnswer: 'Барсик', ownerCode: code } });
  ownerCookie = r.cookie;
} else {
  ownerCookie = ownerLogin.cookie;
}
const project = await api('projects', { method: 'POST', body: { title: `Анкета CDP ${uniq}`, template: 'game' }, cookie: ownerCookie });
const invite = await api(`projects/${project.data.id}/invites`, { method: 'POST', body: { role: 'viewer', hours: 24 }, cookie: ownerCookie });
const user = await api('auth/register', { method: 'POST', body: { login: `cdp_${uniq}`, name: 'Анна', password: 'pass-123', secretQuestion: 'Цвет', secretAnswer: 'синий', inviteToken: invite.data.token } });

const d = await device({ viewport: { width: 1280, height: 860 } });
const { page } = d;
const url = new URL(base);
await page.setCookie({ name: user.cookie.split('=')[0], value: user.cookie.split('=').slice(1).join('='), domain: url.hostname, path: '/' });
await page.goto(site, { waitUntil: 'domcontentloaded' });

// 1. Окно появляется через ~30 с после входа — один раз на устройстве.
await page.waitForSelector('[data-testid="survey-modal"]', { visible: true, timeout: 60_000 });
await page.click('[data-testid="survey-modal"] button[aria-label="Закрыть"]');
const flag = await page.evaluate(() => localStorage.getItem('tentacles-survey-v1'));
assert.equal(flag, '1', 'флаг показа сохранён');

// 2. Закрытие без отправки — окно не возвращается после перезагрузки.
await page.reload({ waitUntil: 'domcontentloaded' });
await pause(34_000);
assert.equal(await page.$('[data-testid="survey-modal"]'), null, 'после закрытия окно больше не появляется');

// 3. Повторный вход — кнопкой в кабинете: аккаунт → поддержка → «Пройти анкету».
await page.waitForSelector('[data-testid="account-chip"]', { visible: true, timeout: 30_000 });
await page.click('[data-testid="account-chip"]');
await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Поддержка'), { timeout: 15_000 });
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Поддержка').click());
await page.waitForFunction(() => document.querySelector('[data-testid="survey-card"]'), { timeout: 15_000 });
await page.evaluate(() => [...document.querySelectorAll('[data-testid="survey-card"] button')].find((b) => b.innerText.includes('Пройти анкету')).click());
await page.waitForSelector('[data-testid="survey-modal"]', { visible: true, timeout: 10_000 });

// 4. Валидация: пустая именная форма — сообщение про имя; под обязательными вопросами — ошибки.
await page.evaluate(() => document.querySelector('input[name="survey-mode"][value="named"]').click());
await page.evaluate(() => document.querySelector('[data-testid="survey-modal"] form').requestSubmit());
await page.waitForFunction(() => [...document.querySelectorAll('[role="alert"]')].some((e) => e.innerText.includes('Укажите имя')), { timeout: 5000 });
await page.waitForSelector('[data-testid="survey-error-q1"]', { timeout: 5000 });
await page.waitForSelector('[data-testid="survey-error-q11"]', { timeout: 5000 });

// 5. Полная анкета: имя, почта, 11 вопросов (обязательные — 1, 2, 3, 9, 11) — открытка с осьминогом.
const typeInto = (label, value) => page.evaluate((l, v) => {
  const el = document.querySelector(`[data-testid="survey-modal"] input[aria-label="${l}"]`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true }));
}, label, value);
const typeArea = (label, value) => page.evaluate((l, v) => {
  const el = document.querySelector(`[data-testid="survey-modal"] textarea[aria-label="${l}"]`);
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, label, value);
const clickChoice = (label) => page.evaluate((l) => {
  const lab = [...document.querySelectorAll('[data-testid="survey-modal"] label')].find((x) => x.innerText.trim() === l);
  lab.querySelector('input').click();
}, label);
await typeInto('Имя', 'Анна');
await typeInto('Почта', 'anna@example.com');
await clickChoice('4');
await clickChoice('Карты и холст');
await clickChoice('Быстро');
await typeArea('Что нравится', 'Нравится, как работает карта');
await typeArea('Главная хотелка', 'Тёмная тема и быстрые шаблоны');
await page.evaluate(() => document.querySelector('[data-testid="survey-modal"] form').requestSubmit());
await page.waitForSelector('[data-testid="survey-thanks"]', { visible: true, timeout: 15_000 });
const thanks = await page.evaluate(() => {
  const box = document.querySelector('[data-testid="survey-thanks"]');
  return { hasSvg: Boolean(box.querySelector('svg[aria-label="Осьминог с открыткой"]')), images: box.querySelectorAll('img, image').length, external: [...box.querySelectorAll('[href], [src]')].filter((e) => /^https?:/.test(e.getAttribute('href') || e.getAttribute('src') || '')).length, mailNote: box.innerText.includes('Открытка отправлена') };
});
assert.ok(thanks.hasSvg, 'открытка — inline SVG осьминога');
assert.equal(thanks.images, 0, 'без картинок');
assert.equal(thanks.external, 0, 'без внешних ссылок');
assert.ok(thanks.mailNote, 'сообщение об открытке на почту');

await finish('анкета: окно один раз, закрытие без отправки, повтор из кабинета, валидация, благодарность с открыткой (inline SVG)');
