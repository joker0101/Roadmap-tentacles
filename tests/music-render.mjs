// 9.0 · офлайн-рендер музыки в Chromium (настоящий WebAudio): пик, клипы, громкость, спектр.
// Пороги спектра — по базовым замерам старого «игрового» движка (центроид ~450 Гц, доля > 6 кГц 0.77–0.88 %
// на пресетах «рабочая/бодрая»). Новый звук должен быть заметно темнее и без ВЧ-пилы.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { device, finish, site } from './lib-browser.mjs';

execFileSync('node_modules/.bin/esbuild', ['tests/music-render-entry.ts', '--bundle', '--format=iife', '--outfile=/tmp/music-render.js', '--log-level=warning']);
const d = await device({ viewport: { width: 800, height: 600 } });
await d.page.goto(site, { waitUntil: 'domcontentloaded' });
await d.page.addScriptTag({ path: '/tmp/music-render.js' });

const run = (mood, intensity, seed) => d.page.evaluate((m, i, s) => window.renderMusic(m, 16, i, s), mood, intensity, seed);
const MOODS = ['calm', 'work'];
const SEEDS = [7, 11, 19];
const report = {};
for (const m of MOODS) {
  report[m] = {};
  for (const s of SEEDS) report[m][s] = { low: await run(m, 0.1, s), high: await run(m, 1, s) };
}
const show = (s) => `${s.bpm}bpm rms ${s.rmsDb.toFixed(1)} peak ${s.peak.toFixed(3)} centroid ${s.centroidHz.toFixed(0)} >3k ${(s.aboveFrac3k * 100).toFixed(2)}% >6k ${(s.aboveFrac6k * 100).toFixed(3)}%`;
for (const m of MOODS) for (const s of SEEDS) console.log(`${m} #${s} низкий накал: ${show(report[m][s].low)}\n${m} #${s} высокий накал: ${show(report[m][s].high)}`);

// Громкость и клипы: пик ниже 0.9, клипов нет, тишины нет (на всех пьесах и накалах).
for (const m of MOODS) for (const s of SEEDS) for (const k of ['low', 'high']) {
  const st = report[m][s][k];
  assert.equal(st.clipped, 0, `${m}/${s}/${k}: клипы ${st.clipped}`);
  assert.ok(st.peak < 0.9, `${m}/${s}/${k}: пик ${st.peak.toFixed(3)} должен быть ниже 0.9`);
  assert.ok(st.rmsDb > -30 && st.rmsDb < -12, `${m}/${s}/${k}: громкость ${st.rmsDb.toFixed(1)} дБ вне 12…30 дБ ниже полной`);
}

// Характер: серьёзный, без игровых тембров. Старый движок: центроид ~450 Гц, > 6 кГц 0.77–0.88 %.
for (const m of MOODS) for (const s of SEEDS) for (const k of ['low', 'high']) {
  const st = report[m][s][k];
  assert.ok(st.centroidHz < 700, `${m}/${s}/${k}: центроид ${st.centroidHz.toFixed(0)} Гц — ярче ожидаемого`);
  assert.ok(st.aboveFrac6k < 0.0005, `${m}/${s}/${k}: доля выше 6 кГц ${(st.aboveFrac6k * 100).toFixed(3)} % — есть ВЧ-пила/шипение`);
  assert.ok(st.aboveFrac3k < 0.01, `${m}/${s}/${k}: доля выше 3 кГц ${(st.aboveFrac3k * 100).toFixed(2)} %`);
}

// Накал слышен, но без рывков: на высоком накале громче и плотнее, чем на низком.
for (const m of MOODS) for (const s of SEEDS) {
  assert.ok(report[m][s].high.rmsDb >= report[m][s].low.rmsDb - 0.2, `${m}/${s}: высокий накал не тише низкого`);
}
// Пресеты различаются громкостью или срезом (рабочая чуть плотнее спокойной).
const avg = (m, k, f) => SEEDS.reduce((a, s) => a + f(report[m][s][k]), 0) / SEEDS.length;
assert.ok(avg('work', 'high', (x) => x.rmsDb) > avg('calm', 'high', (x) => x.rmsDb) - 0.5, 'рабочая не тише спокойной на высоком накале');

await finish(`музыка: офлайн-рендер, пик ≤ ${Math.max(...MOODS.flatMap((m) => SEEDS.map((s) => report[m][s].high.peak))).toFixed(2)}, центроид ≤ ${Math.max(...MOODS.flatMap((m) => SEEDS.map((s) => report[m][s].high.centroidHz))).toFixed(0)} Гц`);
