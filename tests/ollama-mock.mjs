// Заглушка Ollama для тестов: те же маршруты и формат ответа, но без модели. Настоящий Ollama и сеть не нужны.
//   node tests/ollama-mock.mjs 11435   →  OLLAMA_URL=http://127.0.0.1:11435 OLLAMA_MODEL=qwen3.8:27b
// GET /__warm — сколько было прогревов (пустой запрос с keep_alive; в журнал /__calls не попадает). GET /__calls — что пришло. POST /__set {down,mode,delay} — поведение.
import { createServer } from 'node:http';
const port = Number(process.argv[2] || 11435);
let calls = [], warms = [], state = { down: false, mode: 'normal', delay: 0, vram: 19_800_000_000 };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const translated = (text, to) => {
  if (/белорусский/.test(to)) return state.mode === 'bad-be' ? `Плохой перевод и ещё щепотка: ${text}` : `Пераклад: ў ${text.length}`;
  return /английский/.test(to) ? `EN(${text})` : /китайский/.test(to) ? `中文(${text.length})` : `RU(${text})`;
};
function answer(path, b) {
  // 8.2.7: сводка анкет (tests/survey-api.mjs): в запросе тексты анкет «Анкета 1: …».
  if (path === '/api/generate' && /Анкета 1:/.test(b.prompt ?? '')) return 'СВОДКА АНКЕТ: чаще просят тёмную тему и шаблоны; первым шагом — ускорить вход.';
  // 8.2.4: теги действий в чате. Узел выбирается по id из контекста «О выбранном» (как у настоящей модели).
  if (path === '/api/chat') {
    const lastUserText = [...b.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const sysCtx = b.messages.find((m) => m.role === 'system')?.content ?? '';
    const selId = sysCtx.match(/Вопрос о выбранном узле:\nУзел: [^\n]*?\[id ([^,\]]+)/)?.[1];
    const act = (actions, text = '') => `${text}\n\`\`\`json\n${JSON.stringify({ actions })}\n\`\`\``;
    if (/^Создай проект:/.test(lastUserText.trim())) return act([{ type: 'create_project', name: 'Сайт выставки', description: 'Лендинг и заявки' }], 'Создаю проект.');
    // 8.2.6 приёмка §1: «создай N задач» — режимы прозы, битого блока и повтора (tests/ai-create-retry-ui.mjs).
    const retryAsk = /Повтори ответ СТРОГО/.test(lastUserText);
    const origUser = [...b.messages].filter((m) => m.role === 'user').at(retryAsk ? -2 : -1)?.content ?? '';
    if (/созда/i.test(origUser) && /^создай \d+ задач/i.test(origUser) && /^(prose-retry|prose-always|broken-first)$/.test(state.mode)) {
      const nums = origUser.match(/\d+/g) ?? [];
      if (retryAsk && state.mode !== 'prose-always') return act([{ type: 'add_subtasks', parentId: selId, texts: nums.map((n) => `Задача ${n}`) }], 'Добавляю задачи.');
      if (state.mode === 'broken-first' && !retryAsk) return 'Добавляю задачи.\n```json\n{"actions":[{"type":"add_subtasks","parentId":"' + (selId ?? '') + '","texts":["Задача 1"\n```';
      // Прозовый ответ: вводные и нумерованные мета-строки, без блока действий.
      return 'Вы правы, я ошибся в формате ответа. Давайте исправимся.\n\n1. Я подготовил план из ' + nums.length + ' задач, разбитых на блоки.\n2. Понял, сейчас создам.\n3. Подготовить площадку для сборки\n4. Разработать конвейер сборки';
    }
    if (/добавь подзадачи/i.test(lastUserText)) {
      const nums = lastUserText.match(/\d+/g);
      if (!selId) return 'К какой задаче добавить подзадачи? Выберите задачу на карте.';
      if (!nums) return 'Какие подзадачи добавить и сколько? Назовите число или список.';
      return act([{ type: 'add_subtasks', parentId: selId, texts: nums.map((n) => `Подзадача ${n}`) }], 'Добавляю подзадачи.');
    }
    if (/переименуй в «([^»]+)»/.test(lastUserText) && selId) return act([{ type: 'rename', nodeId: selId, text: lastUserText.match(/переименуй в «([^»]+)»/)[1] }], 'Переименовываю.');
    if (/статус готово/.test(lastUserText) && selId) return act([{ type: 'set_status', nodeId: selId, status: 'done' }], 'Ставлю статус.');
    if (/срок (\d{4}-\d{2}-\d{2})/.test(lastUserText) && selId) return act([{ type: 'set_due', nodeId: selId, date: lastUserText.match(/срок (\d{4}-\d{2}-\d{2})/)[1] }], 'Ставлю срок.');
    if (/открой календарь/.test(lastUserText)) return act([{ type: 'open_calendar' }], 'Открываю календарь.');
  }
  // 8.2.4: проект «с нуля» — структура узлов с детьми (родитель → задачи → подзадачи).
  if (/помощник по планированию проектов/.test(b.system ?? '') && /Название проекта: /.test(b.prompt ?? '')) {
    const name = (b.prompt ?? '').match(/Название проекта: (.+)/)?.[1]?.trim() ?? 'Проект';
    return JSON.stringify({ nodes: [
      { id: 'c', text: name, children: ['a', 'b'] },
      { id: 'a', text: 'Макет страницы', children: ['a1'] },
      { id: 'a1', text: 'Дизайн шапки' },
      { id: 'b', text: 'Публикация', children: [] },
    ] });
  }
  // 8.09 П4: агентный цикл и «О выбранном». Предложение — три пункта; «недоволен» — три других; о выбранном — называет узел из контекста.
  if (path === '/api/chat') {
    const lastUser = [...b.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const sysText = b.messages.find((m) => m.role === 'system')?.content ?? '';
    if (/Пользователь недоволен/.test(lastUser)) return '- Заказать датчик\n- Согласовать бюджет\n- Провести испытания';
    // 8.1.0 этап 2: длинная задача (>400 символов) — для теста лимита 400 и баннера синхронизации.
    // 8.2.6 пакет 2 п.1: проза не становится задачей, поэтому длинная задача приходит пунктом списка (>400 символов — проверка лимита).
    if (/Длинная задача/.test(lastUser)) return '- ' + 'Очень подробная задача по трёхмерной графике, разработка уровня с текстурами и освещением, включая анимацию персонажей и проверку на всех устройствах. '.repeat(5).trim();
    if (/Предложи 3 задачи/.test(lastUser)) return '- Собрать стенд\n- Проверить питание\n- Написать прошивку';
    if (/Вопрос о выбранном узле/.test(sysText)) return `Про узел «${sysText.match(/Узел: ([^[\n]+?) \[/)?.[1] ?? '?'}»: что делать дальше — разбить на задачи и назначить срок.`;
  }
  if (path === '/api/chat') { const turns = b.messages.filter((m) => m.role === 'user'); return `Ответ ${turns.length}. Помню: ${turns.map((m) => m.content).join(' | ')}\n- Первый шаг\n- Второй шаг`; }
  if (/^Переведи на/.test(b.system ?? '')) return translated(b.prompt, b.system);
  if (/Подбери один эмодзи/.test(b.prompt)) return state.mode === 'bad' ? 'не знаю' : 'Подойдёт 🚀.';
  // 8.2.7 §3: SVG-иконка. Режим по умолчанию отдаёт иконку с вредоносными частями (их должен срезать санитайзер).
  if (/SVG-иконку/.test(b.prompt)) {
    if (state.mode === 'svg-bad') return 'Не могу нарисовать.';
    if (state.mode === 'svg-empty') return '';
    if (state.mode === 'svg-broken') return '<svg><circle r="9" cx="12" cy="12"></svg>';
    return '<think>набросок</think>```svg\n<svg viewBox="0 0 24 24" onload="x()"><script>alert(1)</script><circle cx="12" cy="12" r="9" fill="#3366cc" onclick="y()"/><path d="M6 12 L18 12" stroke="#ffffff" stroke-width="2" stroke-linecap="round" href="https://evil.example/a"/><text x="0" y="5">Hi</text></svg>\n```';
  }
  if (/Извлеки из текста/.test(b.system ?? '')) return '{"tasks":["Купить датчик","Проверить плату"]}';
  if (/описание узла/.test(b.system ?? '')) return 'Блок собирает показания датчиков.';
  // 8.09 (пункт 9): режим cjk — модель отвечает иероглифами. Перевод на ZH не затрагивается (он обработан выше).
  if (state.mode === 'cjk') return '这是回答。 これは答えです 그렇습니다';
  if (state.mode === 'bad') return 'Извините, не могу.';
  // 8.08: ответы для новых функций. Формат как у настоящей модели: JSON в обёртке.
  const sys = b.system ?? '';
  // 8.08: «Развить с ИИ» — дерево: дети ссылаются по id, у каждого узла 1-3 задачи с днями.
  // 8.09 П3: если в промпте есть контекст узла, дерево строится из его детей и задач (мок не выдумывает тему).
  if (/Разбей задачу \"/.test(sys) && /Контекст узла/.test(sys) && /Дети \(\d+\)|Задачи: /.test(sys.split('Контекст узла')[1] ?? '')) {
    const topic = sys.match(/Разбей задачу \"([^\"]+)\"/)?.[1] ?? 'Задача';
    const ctx = sys.split('Контекст узла')[1] ?? '';
    const kids = (ctx.match(/Дети \(\d+\): ([^\n]+)/)?.[1] ?? '').split('; ').map((x) => x.replace(/; …$/, '').trim()).filter((x) => x && x !== '…').slice(0, 3);
    const tasks = (ctx.match(/Задачи: ([^\n]+)/)?.[1] ?? '').split('; ').map((x) => x.replace(/^\[сделано\] /, '').trim()).filter(Boolean).slice(0, 3);
    const nodes = [{ id: 'k0', text: topic, icon: '🧭', children: kids.map((_, i) => `k${i + 1}`), tasks: [] }];
    kids.forEach((k, i) => nodes.push({ id: `k${i + 1}`, text: k, icon: '⚙️', children: [], tasks: [{ text: tasks[i] ?? `Уточнить ${k}`, days: 2 }] }));
    return JSON.stringify({ nodes, links: [] });
  }
  if (/Разбей задачу \"/.test(sys)) return JSON.stringify({ nodes: [
    { id: 'r1', text: 'Дизайн', icon: '🎨', children: ['r1a', 'r1b'], tasks: [{ text: 'Согласовать палитру', days: 2 }] },
    { id: 'r1a', text: 'Макеты экранов', icon: '🖼️', children: [], tasks: [{ text: 'Нарисовать главную', days: 3 }, { text: 'Нарисовать каталог', days: 4 }] },
    { id: 'r1b', text: 'Иконки', icon: '✏️', children: [], tasks: [{ text: 'Нарисовать 10 иконок', days: 2 }] },
    { id: 'r2', text: 'Разработка', icon: '💻', children: ['r2a'], tasks: [{ text: 'Выбрать стек', days: 1 }] },
    { id: 'r2a', text: 'Вёрстка', icon: '🧱', children: [], tasks: [{ text: 'Сверстать шапку', days: 2 }] },
    { id: 'r3', text: 'Запуск', icon: '🚀', children: [], tasks: [{ text: 'Опубликовать сайт', days: 1 }] }],
    links: [{ from: 'r1', to: 'r2' }, { from: 'r2', to: 'r3' }] });
  if (/помощник по планированию проектов/.test(sys)) return JSON.stringify({ nodes: [
    { id: 'c', text: 'Космические пираты', children: ['a', 'b', 'd', 'e', 'f', 'g'] },
    { id: 'a', text: 'Концепт', icon: 'compass', children: [], tasks: [{ text: 'Питч на одну страницу', days: 3 }, { text: 'Игровой цикл', days: 2 }] },
    { id: 'b', text: 'Прототип', icon: 'code', children: [], tasks: [{ text: 'Управление кораблём', days: 7 }] },
    { id: 'd', text: 'Арт', icon: 'image', children: [], tasks: [{ text: 'Стиль кораблей', days: 5 }, { text: 'Фон космоса', days: 4 }] },
    { id: 'e', text: 'Звук', icon: 'music', children: [], tasks: [{ text: 'Музыка', days: 6 }] },
    { id: 'f', text: 'Плейтест', icon: 'users', children: [], tasks: [{ text: 'Собрать игроков', days: 3 }] },
    { id: 'g', text: 'Релиз', icon: 'rocket', children: [], tasks: [{ text: 'Опубликовать сборку', days: 2 }] }],
    links: [{ from: 'a', to: 'b' }, { from: 'b', to: 'f' }, { from: 'd', to: 'e' }, { from: 'f', to: 'g' }] });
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
  if (req.url === '/__warm') { const out = warms; if (req.method === 'DELETE') warms = []; return json(out); }
  if (state.down) return req.socket.destroy();
  if (req.url === '/api/tags') return json({ models: [{ name: 'qwen3.8:27b' }] });
  // 8.09 П7: загруженные модели и занятая видеопамять (state.vram: байты или null — модель выгружена).
  if (req.url === '/api/ps') return json({ models: state.vram ? [{ name: 'qwen3.8:27b', size_vram: state.vram }] : [] });
  // Прогрев модели (8.09 П4): пустой промпт и keep_alive. Считаем отдельно, чтобы не сдвигать журнал вызовов тестов чата.
  if (body && body.keep_alive !== undefined && body.prompt === '') { warms.push({ path: req.url, body }); await pause(state.delay); return json({ model: body.model, response: '', done: true }); }
  calls.push({ path: req.url, body });
  const text = answer(req.url, body), wrap = (t, done) => (req.url === '/api/chat' ? { message: { role: 'assistant', content: t }, done } : { response: t, done });
  await pause(state.delay);
  if (!body.stream) return json(wrap(text, true));
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
  for (const piece of text.match(/[\s\S]{1,12}/g)) { res.write(`${JSON.stringify(wrap(piece, false))}\n`); await pause(40); }
  res.end(`${JSON.stringify(wrap('', true))}\n`);
}).listen(port, '127.0.0.1', () => console.log(`Заглушка Ollama: ${port}`));
