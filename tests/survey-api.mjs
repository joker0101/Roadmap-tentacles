// 8.2.7 · анкета «Помогите автору улучшить проект»: API, хранение, письма, доступ, ИИ-анализ с согласием.
// Запуск: ./t.sh -r survey-api (нужны DATABASE_URL, WORKSPACE_SETUP_CODE; ollama-mock и smtp-mock запущены).
import assert from 'node:assert/strict';
import pg from 'pg';

const base = (process.argv[2] || 'http://127.0.0.1:8080').replace(/\/$/, '');
const code = process.env.WORKSPACE_SETUP_CODE;
const uniq = Date.now().toString(36);
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

function browser() {
  let cookie = '';
  const request = async (path, { method = 'GET', body, status = 200, raw = false } = {}) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const res = await fetch(`${base}/api/board/${path}`, {
      method, body: payload,
      headers: { Cookie: cookie, 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', ...(payload ? { 'Content-Type': 'application/json' } : {}) },
    });
    const set = res.headers.get('set-cookie');
    if (set) { const c = set.split(';')[0]; cookie = c.endsWith('=') ? '' : c; }
    if (raw) { const text = await res.text(); assert.equal(res.status, status, `${method} ${path}: ${text.slice(0, 200)}`); return text; }
    const type = res.headers.get('content-type') ?? '';
    const data = type.includes('application/json') ? await res.json() : null;
    assert.equal(res.status, status, `${method} ${path}: ${JSON.stringify(data).slice(0, 300)}`);
    return data;
  };
  return { request };
}

const owner = browser(), friend = browser(), stranger = browser(), other = browser();

// Владелец: вход кодом (как в accounts.mjs).
const ownerTry = await owner.request('auth/owner', { method: 'POST', body: { code } });
if (ownerTry.needsRegistration) {
  await owner.request('auth/register', { method: 'POST', status: 201, body: { login: `owner${uniq}`, name: 'Владелец', password: 'owner-pass', secretQuestion: 'Питомец', secretAnswer: 'Барсик', ownerCode: code } });
}
const ownerAccount = await owner.request('account');
assert.equal(ownerAccount.isAdmin, true, 'владелец — is_admin');

// Обычный пользователь: регистрация по приглашению владельца (как в accounts.mjs).
const project = await owner.request('projects', { method: 'POST', status: 201, body: { title: `Анкета ${uniq}`, template: 'game' } });
const invite = await owner.request(`projects/${project.id}/invites`, { method: 'POST', status: 201, body: { role: 'viewer', hours: 24 } });
const friendLogin = `anketa_${uniq}`;
await friend.request('auth/register', { method: 'POST', status: 201, body: { login: friendLogin, name: 'Саша', password: 'pass-123', secretQuestion: 'Любимая игра', secretAnswer: 'Ёжик', email: 'sasha@example.com', inviteToken: invite.token } });
const friendId = (await friend.request('account')).id;
assert.equal((await friend.request('account')).isAdmin, false, 'обычный пользователь — не владелец');

const otherLogin = `anketb_${uniq}`;
await other.request('auth/register', { method: 'POST', status: 201, body: { login: otherLogin, name: 'Женя', password: 'pass-123', secretQuestion: 'Цвет', secretAnswer: 'синий', inviteToken: invite.token } });

// 1. Без входа анкета не принимается.
await stranger.request('support/survey', { method: 'POST', status: 401, body: { mode: 'anonymous', text: 'привет' } });

// 2. Валидация: текст ≤ 2000, имя ≤ 60, почта с проверкой, имя и почта обязательны при «Указать имя и почту».
const long = 'я'.repeat(2001);
await friend.request('support/survey', { method: 'POST', status: 400, body: { mode: 'anonymous', text: long } });
await friend.request('support/survey', { method: 'POST', status: 400, body: { mode: 'named', name: 'Саша', email: 'не почта', text: 'ок' } });
await friend.request('support/survey', { method: 'POST', status: 400, body: { mode: 'named', name: 'А'.repeat(61), email: 'a@example.com', text: 'ок' } });
await friend.request('support/survey', { method: 'POST', status: 400, body: { mode: 'named', name: '', email: 'a@example.com', text: 'ок' } });
await friend.request('support/survey', { method: 'POST', status: 400, body: { mode: 'anonymous', text: '   ' } });

// 3. Анонимно: в БД нет имени, почты и profileId — даже если они переданы.
const anon = await friend.request('support/survey', { method: 'POST', status: 201, body: { mode: 'anonymous', text: 'Анонимный отзыв про карту', name: 'Утечка', email: 'leak@example.com' } });
assert.equal(anon.thanked, false, 'анонимной анкете открытка не уходит');
{
  const { rows } = await db.query('SELECT mode, profile_id, name, email_enc, text FROM board_survey_responses WHERE id = $1', [anon.id]);
  assert.equal(rows[0].mode, 'anonymous');
  assert.equal(rows[0].profile_id, null, 'анонимно: profileId не хранится');
  assert.equal(rows[0].name, null, 'анонимно: имя не хранится');
  assert.equal(rows[0].email_enc, null, 'анонимно: почта не хранится');
  assert.equal(rows[0].text, 'Анонимный отзыв про карту');
}

// 4. Именная: имя и почта сохраняются, почта — в шифре; открытка уходит в очередь писем на адрес анкеты.
const named = await friend.request('support/survey', { method: 'POST', status: 201, body: { mode: 'named', name: 'Саша', email: 'sasha@example.com', text: 'Хочу тёмную тему и быстрые шаблоны' } });
{
  const { rows } = await db.query('SELECT mode, profile_id, name, email_enc FROM board_survey_responses WHERE id = $1', [named.id]);
  assert.equal(rows[0].mode, 'named');
  assert.equal(rows[0].profile_id, friendId, 'именная: profileId — автор');
  assert.equal(rows[0].name, 'Саша');
  assert.ok(rows[0].email_enc && rows[0].email_enc.startsWith('e1$'), 'почта в зашифрованном виде');
  assert.ok(!rows[0].email_enc.includes('sasha'), 'в БД почта не открыта');
}
// SMTP на стенде настроен (smtp-mock), поэтому открытка должна быть поставлена в очередь.
assert.equal(named.thanked, true, 'с почтой и настроенным SMTP открытка ставится');
{
  const { rows } = await db.query("SELECT type, \"to\" FROM email_queue WHERE type = 'survey' AND \"to\" = 'sasha@example.com' ORDER BY created_at DESC LIMIT 1");
  assert.equal(rows.length, 1, 'письмо-открытка в очереди писем');
}

// 4b. 8.2.7 §6: ответы на 11 вопросов. Обязательные поля и «Другое» без текста — ошибки; полная анкета — сохраняется JSON.
const full11 = { q1_rating: 4, q2_most_used: ['maps', 'tasks'], q3_speed: 'fast', q4_likes: 'карта', q5_annoys: 'медленно', q6_missing: ['export', 'other'], q6_other: 'календарь проектов', q7_ai: 'meh', q7_improve: 'короче ответы', q8_encryption: 'very', q9_device: 'both', q10_report_errors: true, q11_wish: 'тёмная тема' };
await friend.request('support/survey', { method: 'POST', status: 400, body: { mode: 'anonymous', text: '', answers: { ...full11, q1_rating: undefined } } });
await friend.request('support/survey', { method: 'POST', status: 400, body: { mode: 'anonymous', text: '', answers: { ...full11, q2_most_used: [] } } });
await friend.request('support/survey', { method: 'POST', status: 400, body: { mode: 'anonymous', text: '', answers: { ...full11, q6_other: '' } } });
await friend.request('support/survey', { method: 'POST', status: 400, body: { mode: 'anonymous', text: '', answers: { ...full11, q11_wish: 'х'.repeat(201) } } });
const structured = await friend.request('support/survey', { method: 'POST', status: 201, body: { mode: 'anonymous', text: '', answers: full11 } });
{
  const { rows } = await db.query('SELECT answers, text FROM board_survey_responses WHERE id = $1', [structured.id]);
  assert.equal(rows[0].answers.q1_rating, 4, 'ответы сохранены JSON');
  assert.equal(rows[0].answers.q11_wish, 'тёмная тема');
  assert.equal(rows[0].text, '', 'старое текстовое поле пустое, когда есть ответы');
}

// 5. Доступ: список, карточка и анализ — только владельцу (403 остальным).
await friend.request('support/surveys', { status: 403 });
await friend.request(`support/surveys/${named.id}`, { status: 403 });
await friend.request('support/surveys/analyze', { method: 'POST', status: 403, body: { consent: true } });

// 6. Владелец видит список: анонимные — «без имени», именная — с именем и почтой; текста в списке нет.
const list = await owner.request('support/surveys');
const rowAnon = list.items.find((r) => r.id === anon.id), rowNamed = list.items.find((r) => r.id === named.id);
assert.ok(rowAnon && rowAnon.name === null && rowAnon.email === null && rowAnon.mode === 'anonymous', 'анонимная в списке без имени и почты');
assert.ok(rowNamed && rowNamed.name === 'Саша' && rowNamed.email === 'sasha@example.com', 'именная в списке: имя и почта');
assert.ok(list.items.every((r) => !('text' in r)), 'в списке нет текста анкеты');
assert.ok(list.unseen >= 2, 'непрочитанные считаются');

// 7. Карточка: полный текст; открытие помечает прочитанным.
const rowStructured = list.items.find((r) => r.id === structured.id);
assert.ok(rowStructured && rowStructured.rating === 4 && rowStructured.wish === 'тёмная тема', 'в списке — оценка и хотелка');
assert.ok(rowNamed && rowNamed.hasAnswers === false, 'старая анкета без ответов в списке помечена');
const legacyOpen = await owner.request(`support/surveys/${named.id}`);
assert.equal(legacyOpen.answers, null, 'старая анкета открывается, ответов нет');
const full = await owner.request(`support/surveys/${named.id}`);
assert.equal(full.text, 'Хочу тёмную тему и быстрые шаблоны', 'полный текст в карточке');
const again = await owner.request('support/surveys');
assert.equal(again.items.find((r) => r.id === named.id).seen, true, 'после открытия анкета прочитана');
const badge = await owner.request('support/badge');
assert.ok(badge.surveys >= 1, `бейдж владельца учитывает непрочитанные: ${badge.surveys}`);
assert.equal((await friend.request('support/badge')).surveys, 0, 'у пользователя бейджа анкет нет');

// 8. ИИ-анализ: без согласия — отказ; с согласием — сводка из мока, и в ответе нет имён и почт.
await owner.request('support/surveys/analyze', { method: 'POST', status: 400, body: { consent: false } });
const stream = await owner.request('support/surveys/analyze', { method: 'POST', status: 200, body: { consent: true }, raw: true });
const parts = stream.split('\n').filter(Boolean).map((l) => JSON.parse(l));
const text = parts.filter((p) => p.t).map((p) => p.t).join('');
assert.ok(text.includes('СВОДКА АНКЕТ'), `сводка от модели: ${text.slice(0, 120)}`);
assert.ok(parts.some((p) => p.done), 'поток завершён');
assert.ok(!text.includes('sasha@example.com'), 'почта не попадает в сводку');

// 9. Письмо владельцу: если у владельца подтверждённая почта. На стенде её может не быть — тогда проверяем, что анкета всё равно принята.
const ownerMailCount = await db.query("SELECT count(*)::int AS n FROM email_queue WHERE type = 'surveyOwner'");
{
  const { rows } = await db.query('SELECT email_verified, email_enc FROM board_profiles WHERE is_admin = true LIMIT 1');
  if (rows[0]?.email_verified && rows[0]?.email_enc) assert.ok(ownerMailCount.rows[0].n >= 1, 'владельцу поставлено письмо о новой анкете');
  else console.log('владелец без подтверждённой почты: письмо владельцу не ставится (ожидаемо)');
}

// 10. Частота: пять анкет за час с одного аккаунта (в том числе анонимных); шестая — 429.
for (let i = 0; i < 5; i += 1) await other.request('support/survey', { method: 'POST', status: 201, body: { mode: 'anonymous', text: `поток ${i}` } });
await other.request('support/survey', { method: 'POST', status: 429, body: { mode: 'anonymous', text: 'лишняя' } });

{ const card = await owner.request(`support/surveys/${structured.id}`); assert.equal(card.answers.q6_other, 'календарь проектов', 'карточка: ответы по вопросам'); assert.equal(card.rows.length, 12, 'карточка: 12 строк вопросов и ответов'); }
console.log(`OK: анонимно без личных полей, именная с шифрованной почтой и открыткой в очереди, доступ только владельцу, ИИ-сводка с согласием, лимит отправок (${list.items.length} анкет в списке)`);
await db.end();
