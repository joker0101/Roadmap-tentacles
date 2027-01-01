// 8.2.6 §7 · офлайн-рендер музыки в Chromium (настоящий WebAudio): уровень, пик, клипы, спектр по полосам.
// Звук собирается из тех же событий, что и в приложении (composer → synth), без файлов.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { device, finish, site } from './lib-browser.mjs';

execFileSync('node_modules/.bin/esbuild', ['tests/music-render-entry.ts', '--bundle', '--format=iife', '--outfile=/tmp/music-render.js', '--log-level=warning']);
const d = await device({ viewport: { width: 800, height: 600 } });
await d.page.goto(site, { waitUntil: 'domcontentloaded' });
await d.page.addScriptTag({ path: '/tmp/music-render.js' });

const run = (id, intensity) => d.page.evaluate((i, n) => window.renderMusic(i, 8, n, 7), id, intensity);
const report = {};
for (const id of ['calm', 'work', 'lively']) {
  report[id] = { low: await run(id, 0.3), high: await run(id, 1) };
}
console.log(Object.entries(report).map(([k, v]) => k + ' low ' + v.low.rmsDb.toFixed(1) + ' high ' + v.high.rmsDb.toFixed(1) + ' peak ' + v.high.peak.toFixed(2) + ' hiBand ' + v.high.highDb.toFixed(1) + ' loBand ' + v.low.lowDb.toFixed(1) + '->' + v.high.lowDb.toFixed(1) + ' hiBand ' + v.low.highDb.toFixed(1) + '->' + v.high.highDb.toFixed(1)).join('\n'));

const sane = (s) => {
  assert.ok(s.clipped === 0, `клипы: ${s.clipped}`);
  assert.ok(s.peak <= 0.98, `пик ${s.peak.toFixed(3)} — выше 0.98`);
  assert.ok(s.rmsDb > -40, `тишина: RMS ${s.rmsDb.toFixed(1)} дБ`);
};
for (const id of ['calm', 'work', 'lively']) { sane(report[id].low); sane(report[id].high); }

// Характер: спокойная без ударных — мало высоких частот; бодрая на накале — заметны и низ (бочка), и верх (хэт).
assert.ok(report.lively.high.highDb > report.calm.high.highDb + 3, 'бодрая ярче спокойной на накале');
assert.ok(report.lively.high.highDb > report.lively.low.highDb + 1, `бодрая: накал добавляет верх (${report.lively.low.highDb.toFixed(1)} → ${report.lively.high.highDb.toFixed(1)} дБ)`);
assert.ok(report.lively.high.rmsDb > report.calm.high.rmsDb, 'бодрая громче спокойной на накале');
// Низ на бодром пресете лимитер почти полностью съедает разницу накала — поэтому здесь проверяется только верх и общая громкость.
assert.ok(report.work.high.rmsDb > report.work.low.rmsDb + 0.5, 'рабочая: накал добавляет громкость');

// 9.0: десять треков — каждый без клипов и тишины; на накале трек звучит заметно громче спокойного.
const TRACKS = ['fog', 'harbor', 'blueprint', 'coffee', 'focus', 'glass', 'tide', 'neon', 'storm', 'peak'];
const runT = (k, intensity) => d.page.evaluate((key, n) => window.renderTrack(key, 8, n, 7), k, intensity);
const tracks = {};
for (const k of TRACKS) {
  tracks[k] = { low: await runT(k, 0.3), high: await runT(k, 1) };
  sane(tracks[k].low); sane(tracks[k].high);
}
console.log(TRACKS.map((k) => `${k} ${tracks[k].low.rmsDb.toFixed(1)}→${tracks[k].high.rmsDb.toFixed(1)}`).join(' | '));
assert.ok(tracks.peak.high.rmsDb > tracks.fog.low.rmsDb + 2, `пик-трек на накале громче тумана: ${tracks.peak.high.rmsDb.toFixed(1)} vs ${tracks.fog.low.rmsDb.toFixed(1)}`);
assert.ok(tracks.storm.high.highDb > tracks.fog.low.highDb + 3, 'грозовой трек на накале ярче тумана');

await finish('музыка: офлайн-рендер (' + ['calm', 'work', 'lively'].map((k) => `${k} ${report[k].high.rmsDb.toFixed(1)} дБ`).join(', ') + ')');
