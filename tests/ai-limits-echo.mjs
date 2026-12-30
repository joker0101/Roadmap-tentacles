// 8.2.5 (п.1, п.5). ИИ даёт до 100 пунктов; «Развить с ИИ» не повторяет название выбранного узла.
import assert from 'node:assert/strict';
const { AI_TEXTS_LIMIT, dropEcho, parseTaskTree, parseActions } = await import('../src/collab/ai-actions.ts');
const { AI_LIST_LIMIT, replyTasks, parseTasks } = await import('../src/collab/ai-text.ts');

// 1) Лимит: 100 пунктов доходят до пользователя (раньше 20/30 — «создай 50», добавилось 20).
assert.equal(AI_LIST_LIMIT, 100); assert.equal(AI_TEXTS_LIMIT, 100);
const fifty = Array.from({ length: 50 }, (_, i) => `${i + 1}. Задача номер ${i + 1}`).join('\n');
assert.equal(replyTasks(`Вот список:\n${fifty}`).length, 50, 'из ответа на 50 пунктов предложено не 50');
const many = Array.from({ length: 130 }, (_, i) => `- Пункт ${i + 1}`).join('\n');
assert.equal(replyTasks(many).length, 100, 'больше 100 пунктов в одном ответе');
assert.equal(parseTasks(JSON.stringify({ tasks: Array.from({ length: 60 }, (_, i) => `Шаг ${i}`) })).length, 60, 'JSON-список задач обрезан раньше 100');

// 2) Эхо: корень с названием выбранного узла не создаётся, его дети становятся ветками узла.
const graph = { roots: [{ id: 'k0', text: 'Сделать сайт', days: null, tasks: [], children: [
  { id: 'k1', text: 'Дизайн', days: null, tasks: [], children: [] },
  { id: 'k2', text: 'Вёрстка', days: null, tasks: [], children: [] },
] }], links: [{ from: 'k0', to: 'k1' }, { from: 'k1', to: 'k2' }] };
const out = dropEcho(graph, '  сделать   сайт! ');
assert.deepEqual(out.roots.map((r) => r.text), ['Дизайн', 'Вёрстка'], 'корень-эхо остался');
assert.equal(out.links.length, 1, 'связь с удалённым корнем не удалена');
const other = dropEcho(graph, 'Другая задача');
assert.equal(other.roots.length, 1, 'чужой корень удалён');

// 3) Дерево задач из «Задачи из текста»: подзадачи 2 уровня сохраняются, глубже двух — нет.
const tree = parseTaskTree({ tasks: [{ text: 'А', subtasks: [{ text: 'Б', subtasks: [{ text: 'В', subtasks: [{ text: 'Г' }] }] }] }] });
assert.equal(tree[0].children[0].children[0].text, 'В');
assert.equal(tree[0].children[0].children[0].children.length, 0, 'глубже 2 уровня подзадач');

// 4) Теги действий: блок с 100 подзадачами разбирается целиком.
const texts = Array.from({ length: 100 }, (_, i) => `Подзадача ${i + 1}`);
const parsed = parseActions('```json\n' + JSON.stringify({ actions: [{ type: 'add_subtasks', parentId: 'n1', texts }] }) + '\n```');
assert.equal(parsed.actions[0].texts.length, 100, 'блок на 100 подзадач обрезан');

console.log('OK: ИИ до 100 пунктов; «Развить с ИИ» не повторяет название узла; дерево задач и теги действий');
