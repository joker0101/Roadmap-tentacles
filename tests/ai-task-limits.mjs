// 8.2.0 этап 2. Лимиты ИИ-текста: задача не длиннее 400 (лимит сервера для открытого текста), ответ без списка — первое предложение до 200,
// служебные фразы в задачи не попадают, заголовок узла — из кавычек или первое предложение до 80, полный текст — в заметку.
import { strict as assert } from 'node:assert';
const { parseTasks, aiNodeTitle, replyTasks, TASK_TEXT_MAX } = await import('../src/collab/ai-text.ts');
const long = 'Очень подробная задача по трёхмерной графике, разработка уровня с текстурами и освещением ' + 'слово '.repeat(120);
assert.equal(TASK_TEXT_MAX, 400, 'лимит совпадает с taskSchema.text (400)');
const parsed = parseTasks(JSON.stringify({ tasks: [long, 'Короткая'] }));
assert.ok(parsed.every((t) => t.length <= 400), `parseTasks: задача длиннее 400: ${parsed.map((t) => t.length)}`);
assert.equal(parsed[1], 'Короткая');
const t3 = aiNodeTitle('Добавлена задача „3D графика, разработка уровня“ в центр карты.');
assert.equal(t3.title, '3D графика, разработка уровня', 'заголовок из кавычек');
assert.ok(t3.note && t3.note.includes('в центр карты'), 'полный текст в заметке');
const t4 = aiNodeTitle('Первое предложение без кавычек. Второе тянется дальше и дальше.');
assert.equal(t4.title, 'Первое предложение без кавычек.', 'первое предложение');
const t5 = aiNodeTitle('Короткий ответ');
assert.equal(t5.note, null, 'короткий ответ без заметки');
const t6 = aiNodeTitle('x'.repeat(300));
assert.ok(t6.title.length <= 80, 'заголовок не длиннее 80');
{
  const one = replyTasks(long);
  assert.equal(one.length, 1);
  assert.ok(one[0].length <= 200, `одна задача до 200 символов: ${one[0].length}`);
  assert.deepEqual(replyTasks('Добавлена задача «Тест» в центр карты.'), [], 'служебная фраза не становится задачей');
  assert.deepEqual(replyTasks('- Собрать стенд\n- Проверить питание\n- Вот ещё пункт'), ['Собрать стенд', 'Проверить питание'], 'служебный пункт отфильтрован');
}
console.log('OK: лимит задач 400, фолбэк ≤200, служебные строки отфильтрованы, заголовки ИИ из кавычек или первого предложения');
