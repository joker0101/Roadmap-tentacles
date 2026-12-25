// 8.07 · 3.1. В журнале есть факт обращения к ИИ, но нет текста. Текста нет в журналах сервера, базе и файлах.
import { assert, calls, done, menu, owner, rows, user } from './lib-ai.mjs';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { device, finish, pause } from './lib-browser.mjs';
const secret = 'Квантовыйбарсук', reply = 'печать-без-ёлок';
const u = await user(await owner(), 'ailog'), d = await device(); await d.login(u); await d.create('Журнал ИИ'); await d.editNode('Этап 1', secret); await pause(2500);
await menu(d, secret, '🧠 Развить с ИИ'); await d.tap('ai-allow'); await d.type('[data-testid="ai-build-dialog"] textarea', reply); await d.wait(() => !document.querySelector('[data-testid="ai-build-run"]').disabled); await d.tap('ai-build-run'); await d.tid('ai-build-preview'); await d.press('Закрыть', '[data-testid="ai-build-dialog"]');
assert(JSON.stringify(await calls()).includes(secret), 'в Ollama текст пришёл');
const audit = await rows("select * from board_audit_log where profile_id=$1 and type='ai_content'", [u.id]); assert.equal(audit.length, 1); assert.match(audit[0].detail, /^развитие узла( \(дерево\))? · карта [0-9a-f-]{36}$/); assert(audit[0].at && audit[0].device);
const words = [secret, reply, 'Собрать стенд', 'Перегрев корпуса'], tables = await rows("select table_name t from information_schema.tables where table_schema='public'");
for (const { t } of tables) for (const w of words) { const [r] = await rows(`select count(*)::int n from "${t}" x where x::text like $1`, [`%${w}%`]); assert.equal(r.n, 0, `${t}: ${w}`); }
const scan = (dir) => { for (const f of existsSync(dir) ? readdirSync(dir) : []) { const p = join(dir, f), s = statSync(p); if (s.isDirectory()) scan(p); else if (s.size < 20e6) { const text = readFileSync(p, 'utf8'); for (const w of words) assert(!text.includes(w), `${p}: ${w}`); } } };
for (const dir of (process.env.AI_LOG_DIRS || process.env.SECURITY_LOG_DIR || 'data/logs').split(':')) scan(dir);
// Чужую карту в запросе указать нельзя, обращение без входа не принимается.
const run = (scope, credentials = 'include') => d.page.evaluate(async (s, c) => (await fetch('/api/board/ai/run', { method: 'POST', credentials: c, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'generate', purpose: 'icon', scope: s, content: true, batch: crypto.randomUUID(), prompt: 'x' }) })).status, scope, credentials);
assert.equal(await run(crypto.randomUUID()), 404); assert.equal(await run('local', 'omit'), 401);
// В кабинете вместо id стоит название: его подставляет устройство.
await d.tap('account-chip'); await d.press('Журнал безопасности'); await d.has('ИИ прочитал содержимое'); await d.has('карта «Журнал ИИ»');
await finish('в журнале кто, когда, карта и вид обращения; текста запроса и ответа нет нигде', done);
