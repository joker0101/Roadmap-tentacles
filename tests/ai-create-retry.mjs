// 8.2.6 приёмка §1: ИИ-чат на «создай N задач» — блок действий или повтор; битый JSON — в отчёт; рассуждение — не задачи.
import assert from 'node:assert/strict';
const { parseActions } = await import('../src/collab/ai-actions.ts');
const { replyTasks, CREATE_INTENT, ACTIONS_ONLY_PROMPT } = await import('../src/collab/ai-text.ts');

// 1) Битый JSON блока — отброшен и посчитан (не молча).
{
  const raw = 'Добавляю.\n```json\n{"actions":[{"type":"add_subtasks","parentId":"r1","texts":["a","b"]}\n```';
  const p = parseActions(raw);
  assert.equal(p.actions.length, 0, 'битый блок не даёт действий');
  assert.equal(p.broken, 1, 'битый блок учтён в отчёте');
  assert.ok(!p.text.includes('"actions"'), 'JSON не остаётся в тексте ответа');
}
// 2) Объекты-действия без обёртки — принимаются; неизвестное действие — в invalid.
{
  const raw = '```json\n[{"type":"add_subtasks","parentId":"r1","texts":["Задача 1","Задача 2"]},{"type":"bogus"}]\n```';
  const p = parseActions(raw);
  assert.equal(p.actions.length, 1, 'действие распознано');
  assert.equal(p.invalid, 1, 'неизвестное действие учтено');
  assert.equal(p.broken, 0);
}
// 3) Прозовый ответ без блока — ни одного действия и ни одной задачи из первого предложения.
{
  const prose = 'Я подготовил план из 100 задач, разбитых на 10 блоков. Вы правы, я ошибся в формате ответа.';
  assert.deepEqual(replyTasks(prose), [], 'первое предложение не становится задачей');
}
// 4) Рассуждение с нумерованными мета-строками: ни одна строка рассуждения не попадает в задачи.
{
  const reasoning = [
    'Вы правы, я ошибся в формате ответа. Давайте исправимся.',
    '1. Я подготовил план из 100 задач, разбитых на 10 блоков.',
    '2. Понял, сейчас создам.',
    '3. Подготовить площадку для сборки',
    '4. Разработать конвейер сборки',
    '5. Вы правы, я ошибся',
    '6. Ниже список задач?',
  ].join('\n');
  const items = replyTasks(reasoning);
  assert.deepEqual(items, ['Подготовить площадку для сборки', 'Разработать конвейер сборки'], `попали только явные задачи: ${JSON.stringify(items)}`);
}
// 5) Явный список задач — кнопка из него работает.
{
  assert.deepEqual(replyTasks('Вот задачи:\n- Купить плитку\n- Проверить сроки'), ['Купить плитку', 'Проверить сроки']);
}
// 6) Намерение «создай» распознаётся; повтор просит только блок действий.
{
  assert.ok(CREATE_INTENT.test('создай 100 задач для сборки робота'));
  assert.ok(CREATE_INTENT.test('добавь подзадачи 1 2 3'));
  assert.equal(CREATE_INTENT.test('что сейчас в проекте?'), false, 'вопрос без создания — без повтора');
  assert.ok(/только|СТРОГО/.test(ACTIONS_ONLY_PROMPT));
}
console.log('OK: битый JSON — в отчёт; блок без обёртки принимается; рассуждение и прозовый ответ не дают задач; явный список работает; повтор только за блоком');
