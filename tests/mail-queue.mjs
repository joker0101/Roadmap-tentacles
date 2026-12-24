// Проверка почтовой очереди ТЕНТАКЛИ (Этап 1).
//
// Режим fail   : SMTP недоступен → письмо попадает в очередь, попытка падает,
//                после 3 попыток статус `failed`, пароль не утекает в ошибку.
// Режим recover: сервер перезапущен с рабочим SMTP → failed-письма поднимаются
//                при старте и уходят (статус `sent` в журнале кабинета).
//
// Запуск:
//   DATABASE_URL=... SMTP_PASS=... node tests/mail-queue.mjs http://localhost:3100 fail
//   DATABASE_URL=... node tests/mail-queue.mjs http://localhost:3100 recover
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { Client } from 'pg';

const base = (process.argv[2] || 'http://localhost:3100').replace(/\/$/, '');
const mode = process.argv[3] || 'fail';
const STATE = '/tmp/mail-queue-state.json';
const SECRET_PASS = 'SuperSecretPass_9f2a';

function browser() {
  let cookie = '';
  const request = async (path, { method = 'GET', body, status = 200 } = {}) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const res = await fetch(`${base}/api/board/${path}`, {
      method,
      body: payload,
      headers: { Cookie: cookie, ...(payload ? { 'Content-Type': 'application/json' } : {}) },
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') ?? '';
    const data = type.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    assert.equal(res.status, status, `${method} ${path}: ${JSON.stringify(data).slice(0, 300)}`);
    return data;
  };
  return { request };
}

const sql = async (text, params = []) => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try { return (await client.query(text, params)).rows; } finally { await client.end(); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitUntil = async (fn, ms = 20000, step = 400) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await sleep(step);
  }
  return null;
};

if (mode === 'fail') {
  const uniq = Date.now().toString(36);
  const user = browser();
  const login = `mail${uniq}`;

  // 1. Регистрация с почтой → приветственное письмо уходит в очередь.
  await user.request('auth/register', {
    method: 'POST', status: 201,
    body: { login, name: 'Тест Почты', password: 'secret-1', secretQuestion: 'Питомец', secretAnswer: 'Барсик', email: `${uniq}@example.com` },
  });

  // Почта начинает работать после подтверждения кодом из письма.
  const [letter] = await sql('SELECT text FROM email_queue ORDER BY created_at DESC LIMIT 1');
  await user.request('account/email-confirm', { method: 'POST', body: { code: letter.text.match(/\b\d{6}\b/)[0] } });
  await sql("DELETE FROM email_queue WHERE type NOT IN ('mailConnected', 'test')");

  // 2. Тестовое письмо из кабинета.
  await user.request('account/email-test', { method: 'POST', body: {} });

  // 3. Журнал должен сразу показать письма.
  const first = await waitUntil(async () => {
    const { mail } = await user.request('account/mail');
    return mail.length >= 2 ? mail : null;
  }, 8000);
  assert(first, 'в журнале нет писем после регистрации и теста');
  const types = first.map((m) => m.type).sort();
  assert.deepEqual(types, ['mailConnected', 'test'], `неожиданные типы: ${types}`);
  assert(first.every((m) => m.status === 'queued' || m.status === 'failed'), 'письма должны быть queued/failed при нерабочем SMTP');

  // 4. Первая попытка падает, текст ошибки записан, пароля в нём нет.
  const tried = await waitUntil(async () => {
    const rows = await sql('SELECT id, status, attempts, last_error FROM email_queue ORDER BY created_at DESC LIMIT 5');
    return rows.every((r) => r.attempts >= 1) && rows.length >= 2 ? rows : null;
  }, 15000);
  assert(tried, 'воркер не сделал ни одной попытки отправки');
  for (const row of tried) {
    assert(row.last_error, `у письма ${row.id} нет текста ошибки`);
    assert(!row.last_error.includes(SECRET_PASS), 'в ошибке утек пароль SMTP');
  }
  const testRow = tried.find((r) => r.last_error && /SMTP|connect|ECONN|refused|timeout/i.test(r.last_error));
  assert(testRow, `ошибка не похожа на сбой SMTP: ${tried.map((r) => r.last_error).join(' | ')}`);

  // 5. Ускоряем лестницу повторов: 2 попытки → следующая (3-я) делает статус failed.
  await sql('UPDATE email_queue SET attempts = 2, next_attempt_at = now() WHERE attempts < 3');
  const failed = await waitUntil(async () => {
    const rows = await sql(`SELECT id, status, attempts, last_error FROM email_queue WHERE status = 'failed'`);
    return rows.length >= 1 ? rows : null;
  }, 20000);
  assert(failed, 'письмо не перешло в статус failed после 3 попыток');
  assert.equal(failed[0].attempts, 3, 'после failed должно быть ровно 3 попытки');
  assert(failed[0].last_error && failed[0].last_error.length > 5, 'нет текста ошибки у failed-письма');

  // 6. Приложение живо, API отвечает.
  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200, 'healthcheck упал из-за сломанного SMTP');

  writeFileSync(STATE, JSON.stringify({ login, password: 'secret-1' }));
  console.log('OK(fail): письма в очереди, попытки записаны, статус failed, пароль не утек, healthcheck 200.');
} else {
  const state = JSON.parse(readFileSync(STATE, 'utf8'));
  const user = browser();
  await user.request('auth/login', { method: 'POST', body: { login: state.login, password: state.password } });

  // После перезапуска failed-письма поднимаются в очередь и уходят на рабочий SMTP.
  const sent = await waitUntil(async () => {
    const { mail } = await user.request('account/mail');
    return mail.filter((m) => m.status === 'sent').length >= 2 ? mail : null;
  }, 25000, 500);
  assert(sent, 'после перезапуска письма не ушли (нет sent в журнале)');
  const statuses = sent.map((m) => m.status);
  assert(statuses.includes('sent'), `нет отправленных писем: ${statuses}`);
  assert.equal(sent.filter((m) => m.type === 'test')[0].status, 'sent', 'тестовое письмо не отправлено');
  assert.equal(sent.filter((m) => m.type === 'mailConnected')[0].status, 'sent', 'приветственное письмо не отправлено');
  assert(sent.every((m) => !m.lastError), 'у отправленных писем осталась ошибка');

  // Шаблон: логотип (data-URL), тёмная тема, имя отправителя, текстовая версия.
  const rows = await sql(`SELECT type, subject, html, text FROM email_queue WHERE status = 'sent' ORDER BY sent_at DESC LIMIT 5`);
  assert(rows.length >= 2, 'в БД нет отправленных писем');
  for (const row of rows) {
    assert(row.html.includes('data:image/svg+xml;base64,'), `${row.type}: нет логотипа в письме`);
    assert(row.html.includes('ТЕНТАКЛИ'), `${row.type}: нет бренда в письме`);
    assert(row.html.includes('#0f1a2c'), `${row.type}: нет тёмной темы приложения`);
    assert(row.text && row.text.length > 30, `${row.type}: нет текстовой версии`);
    assert(row.subject.includes('ТЕНТАКЛИ'), `${row.type}: тема без бренда`);
  }
  const recovery = rows.find((r) => r.type === 'recoveryCode');
  if (recovery) assert(/\d{6}/.test(recovery.html), 'код восстановления отсутствует в письме');

  // Журнал кабинета отдаёт только свои письма и без секретов.
  const { mail } = await user.request('account/mail');
  assert(mail.length >= 2 && mail.length <= 10, `нужно до 10 писем, получено ${mail.length}`);
  assert(!JSON.stringify(mail).includes(SECRET_PASS), 'в ответе API утек пароль SMTP');
  assert(!JSON.stringify(mail).includes('html'), 'в журнал не должен попадать HTML письма');

  console.log('OK(recover): после перезапуска failed-письма ушли, шаблон с логотипом и текстовой версией, журнал чистый.');
}
