// Заглушка Ollama для тестов: те же маршруты и формат ответа, но без модели. Настоящий Ollama и сеть не нужны.
//   node tests/ollama-mock.mjs 11435   →  OLLAMA_URL=http://127.0.0.1:11435 OLLAMA_MODEL=qwen3.8:27b
// GET /__calls — что пришло. POST /__set {down,mode,delay} — поведение.
import { createServer } from 'node:http';
const port = Number(process.argv[2] || 11435);
let calls = [], state = { down: false, mode: 'normal', delay: 0 };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const translated = (text, to) => {
  if (/белорусский/.test(to)) return state.mode === 'bad-be' ? `Плохой перевод и ещё щепотка: ${text}` : `Пераклад: ў ${text.length}`;
  return /английский/.test(to) ? `EN(${text})` : /китайский/.test(to) ? `中文(${text.length})` : `RU(${text})`;
};
function answer(path, b) {
  if (path === '/api/chat') { const turns = b.messages.filter((m) => m.role === 'user'); return `Ответ ${turns.length}. Помню: ${turns.map((m) => m.content).join(' | ')}\n- Первый шаг\n- Второй шаг`; }
  if (/^Переведи на/.test(b.system ?? '')) return translated(b.prompt, b.system);
  if (/Подбери один эмодзи/.test(b.prompt)) return state.mode === 'bad' ? 'не знаю' : 'Подойдёт 🚀.';
  if (/Извлеки из текста/.test(b.system ?? '')) return '{"tasks":["Купить датчик","Проверить плату"]}';
  if (/описание узла/.test(b.system ?? '')) return 'Блок собирает показания датчиков.';
  if (state.mode === 'bad') return 'Извините, не могу.';
  // 8.08: ответы для новых функций. Формат как у настоящей модели: JSON в обёртке.
  const sys = b.system ?? '';
  if (/Для узла создай 4-6 ДОЧЕРНИХ/.test(sys)) return JSON.stringify({ nodes: [
    { text: 'Концепт', tasks: ['Описать механику', 'Собрать референсы'] }, { text: 'Прототип', tasks: ['Серые блоки', 'Проверить управление'] },
    { text: 'Арт', tasks: ['Стиль', 'Персонаж'] }, { text: 'Звук', tasks: ['Музыкальная тема'] }, { text: 'Плейтест', tasks: ['Собрать отзывы'] }],
    links: [{ from: 'Концепт', to: 'Прототип' }, { from: 'Прототип', to: 'Плейтест' }, { from: 'Арт', to: 'Звук' }] });
  if (/помощник по планированию проектов/.test(sys)) return JSON.stringify({ nodes: [
    { id: 'c', text: 'Космические пираты', children: ['a', 'b', 'd', 'e', 'f', 'g'] },
    { id: 'a', text: 'Концепт', icon: 'compass', children: [], tasks: [{ text: 'Питч на одну страницу', days: 3 }, { text: 'Игровой цикл', days: 2 }] },
    { id: 'b', text: 'Прототип', icon: 'code', children: [], tasks: [{ text: 'Управление кораблём', days: 7 }] },
    { id: 'd', text: 'Арт', icon: 'image', children: [], tasks: [{ text: 'Стиль кораблей', days: 5 }, { text: 'Фон космоса', days: 4 }] },
    { id: 'e', text: 'Звук', icon: 'music', children: [], tasks: [{ text: 'Музыка', days: 6 }] },
    { id: 'f', text: 'Плейтест', icon: 'users', children: [], tasks: [{ text: 'Собрать игроков', days: 3 }] },
    { id: 'g', text: 'Релиз', icon: 'rocket', children: [], tasks: [{ text: 'Опубликовать сборку', days: 2 }] }],
    links: [{ from: 'a', to: 'b' }, { from: 'b', to: 'f' }, { from: 'd', to: 'e' }, { from: 'f', to: 'g' }] });
  if (/Разбей задачу на дерево/.test(sys)) return JSON.stringify({ subtasks: [
    { text: 'Собрать требования', children: [{ text: 'Опросить заказчика', depends: [] }] },
    { text: 'Сделать макет', depends: ['Собрать требования'], children: [{ text: 'Выбрать цвета', depends: [] }, { text: 'Вёрстка страниц', depends: ['Выбрать цвета'] }] },
    { text: 'Написать код', depends: ['Сделать макет'], children: [{ text: 'Настроить хостинг', depends: [] }] },
    { text: 'Запустить', depends: ['Написать код'], children: [] }] });
  if (/составь GDD/.test(sys)) return JSON.stringify({ sections: [
    { title: 'Жанр', tasks: ['Определить поджанр'] }, { title: 'Сеттинг', tasks: ['Описать вселенную', 'Карта галактики'] },
    { title: 'Механики', tasks: ['Бой в космосе', 'Торговля'] }, { title: 'Персонажи', tasks: ['Капитан', 'Команда'] },
    { title: 'Уровни', tasks: ['Первые 5 секторов'] }, { title: 'Монетизация', tasks: ['Косметика кораблей'] },
    { title: 'Технический стек', tasks: ['Движок', 'Сервер'] }] });
  if (/Сгенерируй 10-15 идей/.test(sys)) return JSON.stringify({ ideas: ['Приз за первый отзыв', 'Письмо с кейсом', 'Подкаст с клиентом', 'Видео-обзор за минуту', 'Скидка для друзей', 'Партнёрский блог', 'Конкурс рисунков', 'Бесплатный пробный период', 'Розыгрыш в соцсетях', 'Вебинар по теме', 'Гостевой пост', 'Мини-игра на сайте'] });
  if (/Из текста встречи/.test(sys)) return JSON.stringify({ participants: ['Анна', 'Игорь', 'Мария'], decisions: ['Печатать корпус из PETG', 'Релиз в марте'], tasks: [
    { text: 'Заказать филамент', assignee: 'Игорь', days: 3 }, { text: 'Проверить допуски', assignee: 'Анна', days: 5 }, { text: 'Подготовить релиз', assignee: 'Мария', days: 10 }] });
  if (/Предложи 10 вариантов названия/.test(sys)) return JSON.stringify({ names: ['Звёздный кодекс', 'Орбита пиратов', 'Чёрный трюм', 'Туманность', 'Капитан и карта', 'Дрейф', 'Маяк на краю', 'Ледяной ветер', 'Курс на закат', 'Тихий рейд'] });
  return '<think>думаю {"tasks":[]}</think>Вот ответ:\n```json\n{"tasks":["Собрать стенд","Проверить питание","Написать прошивку",],"risks":["Перегрев корпуса","Долгая доставка"],"days":"4,5"}\n```\nГотово!';
}
createServer(async (req, res) => {
  let raw = ''; for await (const c of req) raw += c;
  const body = raw ? JSON.parse(raw) : null, json = (v, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
  if (req.url === '/__calls') { const out = calls; if (req.method === 'DELETE') calls = []; return json(out); }
  if (req.url === '/__set') { state = { ...state, ...body }; return json(state); }
  if (state.down) return req.socket.destroy();
  if (req.url === '/api/tags') return json({ models: [{ name: 'qwen3.8:27b' }] });
  calls.push({ path: req.url, body });
  const text = answer(req.url, body), wrap = (t, done) => (req.url === '/api/chat' ? { message: { role: 'assistant', content: t }, done } : { response: t, done });
  await pause(state.delay);
  if (!body.stream) return json(wrap(text, true));
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
  for (const piece of text.match(/[\s\S]{1,12}/g)) { res.write(`${JSON.stringify(wrap(piece, false))}\n`); await pause(40); }
  res.end(`${JSON.stringify(wrap('', true))}\n`);
}).listen(port, '127.0.0.1', () => console.log(`Заглушка Ollama: ${port}`));
