// 8.06 · 4.4. Push «вас упомянули»: тело пустое, подпись верная, выход отключает. Серверу нужен PUSH_TEST_URL=http://127.0.0.1:2626/
import { assert, done, env, owner, core, rows, user } from './lib-805.mjs';
import { createServer } from 'node:http';
import { createPublicKey, verify } from 'node:crypto';
import { device, finish, pause } from './lib-browser.mjs';
const got = []; let status = 201; const TEST = 'http://127.0.0.1:2626/';
const mock = createServer((req, res) => { const body = []; req.on('data', (c) => body.push(c)); req.on('end', () => { got.push({ url: req.url, headers: req.headers, body: Buffer.concat(body) }); res.writeHead(status).end(); }); }).listen(2626, '127.0.0.1');
const o = await owner(), u = await user(o, 'pushed'), key = await core.newContentKey();
const [{ project_id: map }] = await rows('select project_id from board_members where profile_id=$1', [u.id]);
const nodeId = 'r', say = async (mentions = [u.id]) => { await o.go(`projects/${map}/comments`, { nodeId, text: env.sealString(key, 'СЕКРЕТ', env.commentContext(map, nodeId)), mentions }); await pause(900); };
// Сервер не ходит по чужим адресам.
for (const endpoint of ['http://192.168.1.1/admin', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://127.0.0.1/x']) await assert.rejects(() => u.go('push', { endpoint }), /неизвестный сервис/, endpoint);
await say(); assert.equal(got.length, 0, 'без подписки сигнала нет');
const { publicKey } = await u.go('push'); await u.go('push', { endpoint: `${TEST}one` }); assert.equal((await u.go('push')).on, true);
await say([]); assert.equal(got.length, 0, 'без упоминания сигнала нет'); await say(); assert.equal(got.length, 1);
const [hit] = got; assert.equal(hit.body.length, 0, 'тело пустое'); assert(!/СЕКРЕТ|Приглашение|pushed|Корень/i.test(decodeURIComponent(JSON.stringify(hit.headers)))); assert(!JSON.stringify(hit.headers).includes(map));
const [, jwt, k] = /^vapid t=(\S+), k=(\S+)$/.exec(hit.headers.authorization), [h, p, s] = jwt.split('.'), raw = Buffer.from(k, 'base64url'); assert.equal(k, publicKey);
assert(verify('sha256', Buffer.from(`${h}.${p}`), { key: createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')), 'подпись сервера верна');
const claims = JSON.parse(Buffer.from(p, 'base64url')); assert.equal(claims.aud, 'http://127.0.0.1:2626'); assert(claims.exp > Date.now() / 1000 && claims.exp < Date.now() / 1000 + 86_400);
await say(); assert.equal(got.length, 1, 'не чаще раза в 30 секунд');
const [stored] = await rows('select endpoint from board_push_subscriptions where profile_id=$1', [u.id]); assert.match(stored.endpoint, /^srv:/, 'адрес подписки зашифрован'); const [vapid] = await rows("select value from board_server_settings where key='push_key'"); assert.match(vapid.value, /^srv:/);
const notice = (await u.go('account/notices')).notices.find((n) => n.kind === 'mention'); assert.equal(notice.refId, map); assert(!/СЕКРЕТ/.test(JSON.stringify(notice)));
status = 410; await pause(30_000); await say(); assert.equal(got.length, 2); assert.equal((await u.go('push')).on, false, 'мёртвая подписка удалена'); status = 201;
// Браузер: в безголовом Chrome уведомления запрещены, а сервис Google из песочницы недоступен. Разрешение и подписку подменяем, код воркера настоящий.
const d = await device(); await d.login(u);
await d.page.evaluate((url) => { Object.defineProperty(Notification, 'permission', { get: () => (window.__asked ? 'granted' : 'default') }); Notification.requestPermission = async () => { window.__asked = true; return 'granted'; }; let sub = null; const make = () => ({ endpoint: `${url}browser`, unsubscribe: async () => { sub = null; return true; } }); PushManager.prototype.subscribe = async (o) => { window.__opts = [o.userVisibleOnly, o.applicationServerKey.length]; return (sub = make()); }; PushManager.prototype.getSubscription = async () => sub; }, TEST);
await d.tap('account-chip'); await d.press('Устройства'); await d.tap('push-on'); await d.tid('push-off'); assert.deepEqual(await d.page.evaluate(() => window.__opts), [true, 65]);
await pause(30_000); await say(); assert.equal(got.at(-1).url, '/browser'); assert.equal(got.at(-1).body.length, 0);
const target = await d.page.browser().waitForTarget((t) => t.type() === 'service_worker' && t.browserContext() === d.ctx), worker = await target.worker();
const deliver = (focused) => worker.evaluate(async (f) => { const shown = []; self.registration.showNotification = async (title, o) => { shown.push([title, o.body]); }; self.clients.matchAll = async () => [{ focused: f }]; let wait; const e = new PushEvent('push'); e.waitUntil = (p) => { wait = p; }; self.dispatchEvent(e); await wait; return shown; }, focused);
assert.deepEqual(await deliver(false), [['ТЕНТАКЛИ', 'Вас упомянули. Откройте программу, чтобы прочитать.']]); assert.deepEqual(await deliver(true), [], 'перед открытой программой уведомление лишнее');
await d.tap('push-off'); await d.tid('push-on'); assert.equal((await rows('select 1 from board_push_subscriptions where profile_id=$1', [u.id])).length, 0);
// Выход из аккаунта снимает подписку сам.
await u.go('push', { endpoint: `${TEST}two` }); await u.go('auth/logout', {}); assert.equal((await rows('select 1 from board_push_subscriptions where profile_id=$1', [u.id])).length, 0, 'после выхода сигналов нет');
mock.close(); await finish('push приходит без содержимого, адрес подписки зашифрован, отключение и выход его останавливают', done);
