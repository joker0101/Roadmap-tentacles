// 8.2.7 §5: юнит-тест журнала приложения (без содержимого карт, кольцевой буфер 500).
import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};

const log = await import('../src/collab/client/app-log');

// Цитаты и переводы строк из пользовательского текста не попадают в журнал.
const clean = log.sanitizeMessage('Ошибка: "Моя секретная карта"\nстрока 2 «личный текст»');
assert.ok(!clean.includes('секретная'), clean);
assert.ok(!clean.includes('личный'), clean);
assert.ok(!clean.includes('\n'));
assert.ok(log.sanitizeMessage('x'.repeat(1000)).length <= 160);

// Кольцевой буфер: после 520 записей остаются последние 500.
log.clearAppLog();
for (let i = 0; i < 520; i++) log.logEvent('info', 'sync', `code-${i}`, 'ok');
const entries = log.readAppLog();
assert.equal(entries.length, 500);
assert.equal(entries[0].code, 'code-20');
assert.equal(entries[499].code, 'code-519');

// Текст для скачивания содержит заголовок и строки в одном формате.
const txt = log.appLogText(entries.slice(-2));
assert.match(txt, /^Журнал ТЕНТАКЛИ · записей: 2/);
assert.equal(txt.split('\n').length, 3);

// Очистка.
log.clearAppLog();
assert.equal(log.readAppLog().length, 0);

// Битый JSON не роняет чтение.
store.set('tentacles-app-log-v1', '{oops');
assert.deepEqual(log.readAppLog(), []);

console.log('app-log-unit OK');
