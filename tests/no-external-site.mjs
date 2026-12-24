// 8.07 · 1.1. Ни в коде, ни на экране нет ссылок на сторонний сайт карт.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { assert, done } from './lib-807.mjs';
import { device, finish } from './lib-browser.mjs';
const root = new URL('..', import.meta.url).pathname, bad = /mind-?map-?online/i;
const walk = (p) => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => walk(join(p, f))) : [p]);
for (const f of ['src', 'public', 'server', 'deploy'].flatMap((p) => walk(join(root, p)))) assert(!bad.test(readFileSync(f, 'utf8')), f);
const d = await device(); assert(!bad.test(await d.page.content())); await d.has('ИИ-помощник');
assert.deepEqual(await d.page.$$eval('a[href^="http"]', (all) => all.map((a) => a.href).filter((h) => new URL(h).host !== location.host)), [], 'внешних ссылок на стартовом экране нет');
await finish('упоминаний стороннего сайта нет', done);
