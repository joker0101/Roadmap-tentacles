// 8.06 · 4.1. Установка, значок и офлайн-оболочка: без сети программа открывается, карта и её правка сохраняются.
import { assert, done, owner, user } from './lib-805.mjs';
import { readFileSync } from 'node:fs';
import { device, finish, pause, site } from './lib-browser.mjs';
const manifest = await (await fetch(`${site}/manifest.webmanifest`)).json();
assert.equal(manifest.display, 'standalone'); assert.equal(manifest.start_url, '/'); assert(manifest.icons.length > 0);
for (const icon of manifest.icons) assert.equal((await fetch(site + icon.src)).status, 200, `значок ${icon.src} есть`);
assert.equal(await (await fetch(`${site}/sw.js`)).text(), readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), 'public/sw.js не изменён');
assert.match((await fetch(`${site}/app-sw.js`)).headers.get('content-type'), /javascript/);
const u = await user(await owner(), 'pwa'), d = await device(); await d.login(u); await d.create('Без сети'); await pause(2500);
// Chrome сам проверяет, можно ли установить программу.
const cdp = await d.page.createCDPSession(), problems = (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.map((e) => e.errorId).filter((e) => e !== 'in-incognito');
assert.deepEqual(problems, [], 'Chrome разрешает установку');
await d.tap('account-chip'); await d.press('Устройства'); await d.tid('this-device'); await d.has('Установить как приложение'); await d.page.screenshot({ path: '/tmp/device.png' }); await d.page.keyboard.press('Escape'); await d.press('Закрыть', '[aria-label="Личный кабинет"]').catch(() => {});
assert.equal(await d.page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => 'готов'), new Promise((r) => setTimeout(r, 8000, 'завис'))])), 'готов', 'воркер ставится, даже если части файлов нет'); await pause(17_000);
const off = { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 };
const sw = await d.page.browser().waitForTarget((t) => t.type() === 'service_worker' && t.browserContext() === d.ctx), worker = await sw.createCDPSession();
for (const s of [cdp, worker]) { await s.send('Network.enable'); await s.send('Network.emulateNetworkConditions', off); }
assert.equal(await d.page.evaluate(() => fetch('/api/health').then(() => 'сеть', () => 'нет сети')), 'нет сети');
const open = async () => { await d.reload(); if (await d.page.$('[data-testid="start-screen"]')) { await d.card('Без сети'); await d.openCard('Без сети'); } };
await open(); await d.onMap('Этап 1'); await d.editNode('Этап 1', 'Офлайн правка'); await pause(1200); await d.page.screenshot({ path: '/tmp/offline.png' });
await open(); await d.onMap('Офлайн правка');
for (const s of [cdp, worker]) await s.send('Network.emulateNetworkConditions', { ...off, offline: false, downloadThroughput: -1, uploadThroughput: -1 });
await open(); await pause(4000); const p = await device({ phone: true }); await p.login(u); await p.card('Без сети'); await p.openCard('Без сети'); await p.onMap('Офлайн правка');
await finish('программу можно установить, без сети она открывается, правка уходит на сервер после подключения', done);
