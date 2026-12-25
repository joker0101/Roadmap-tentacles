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
