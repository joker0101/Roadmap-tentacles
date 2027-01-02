// 8.2.6 §3. Создатель приложения: детерминированный ответ и контакты.
import assert from 'node:assert/strict';
const { isCreatorQuestion, CREATOR_ANSWER, CREATOR_LINKS, CHAT_PROMPT } = await import('../src/collab/ai-text.ts');

// Вопросы о создателе распознаются (разные формулировки).
for (const q of ['Кто создатель приложения?', 'кто тебя создал', 'Кто тебя создал?', 'Кто автор приложения', 'кто создатель тентакли', 'Какой разработчик? Кто тебя сделал', 'кто вас разработал']) {
  assert.equal(isCreatorQuestion(q), true, `не распознано: «${q}»`);
}
// Обычные вопросы о проекте — не создатель.
for (const q of ['Создай задачу про сервер', 'Что делать дальше?', 'Кто ответственный за задачу?', 'Сделай резюме карты']) {
  assert.equal(isCreatorQuestion(q), false, `ложное срабатывание: «${q}»`);
}

// Фраза — точная.
assert.equal(CREATOR_ANSWER, 'Создатель ТЕНТАКЛИ — Дубровин Пётр, приложение создано в 2026 году.');

// Контакты — точные адреса.
const href = Object.fromEntries(CREATOR_LINKS.map((c) => [c.id, c.href]));
assert.equal(href.mail, 'mailto:joker_petr@mail.ru');
assert.equal(href.youtube, 'https://www.youtube.com/@SuperJoker0101/videos');
assert.equal(href.rutube, 'https://rutube.ru/channel/26449493/videos/');
assert.equal(href.vk, 'https://vk.ru/petrdubrovin');
assert.equal(CREATOR_LINKS.length, 4);
for (const c of CREATOR_LINKS.filter((x) => x.id !== 'mail')) assert.ok(c.href.startsWith('https://'), 'внешние ссылки только https');

// Свободные формулировки модели: фраза есть и в системном промпте.
assert.ok(CHAT_PROMPT.includes(CREATOR_ANSWER), 'фраза создателя должна быть в системном промпте');

console.log('OK: создатель — «Дубровин Пётр, 2026»; вопрос распознан; 4 контакта с верными href (mailto и https)');
