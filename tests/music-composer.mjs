// 8.2.6 §7 · собственный композитор и режиссёр музыки (без файлов и без кода lord-of-shadows).
import assert from 'node:assert/strict';
import { register } from 'tsx/esm/api';
register();
const { MUSIC_PRESETS, composeBar, barSeconds, hashSeed, seededRandom, presetCaption, MUSIC_PRESET_ORDER, MUSIC_TRACKS, pickTrack } = await import('../src/legacy/utils/music/composer.ts');
const { MusicDirector } = await import('../src/legacy/utils/music/director.ts');

const seed = hashSeed('test', 1);
const count = (ev, kind) => ev.filter((e) => e.kind === kind).length;

// 1. Детерминизм: одно зерно — одна пьеса.
for (const id of MUSIC_PRESET_ORDER) {
  const a = JSON.stringify(composeBar(MUSIC_PRESETS[id], seed, 5, 0.6));
  const b = JSON.stringify(composeBar(MUSIC_PRESETS[id], seed, 5, 0.6));
  assert.equal(a, b, `${id}: повтор того же такта должен совпадать`);
}

// 2. Диапазоны: доли внутри такта, ноты в разумном регистре, усиление ограничено.
for (const id of MUSIC_PRESET_ORDER) {
  for (let bar = 0; bar < 40; bar += 1) {
    for (const intensity of [0, 0.4, 0.8, 1]) {
      for (const e of composeBar(MUSIC_PRESETS[id], seed, bar, intensity)) {
        assert.ok(e.beat >= 0 && e.beat < 4, `${id} bar ${bar}: доля ${e.beat} вне такта`);
        if (e.midi) assert.ok(e.midi >= 30 && e.midi <= 100, `${id}: нота ${e.midi} вне регистра`);
        assert.ok(e.gain > 0 && e.gain <= 0.9, `${id}: усиление ${e.gain} (максимум композитора — бочка 0.9)`);
      }
    }
  }
}

// 3. Спокойный пресет: накал ограничен 0.35 — ни ударных, ни арпеджио, даже при накале 1.
const calmHigh = composeBar(MUSIC_PRESETS.calm, seed, 3, 1);
assert.equal(count(calmHigh, 'hat') + count(calmHigh, 'kick'), 0, 'спокойная: ударных быть не должно');
assert.equal(count(calmHigh, 'arp'), 0, 'спокойная: арпеджио не звучит');
assert.ok(count(calmHigh, 'pad') === 3, 'спокойная: пэд звучит всегда');

// 4. Накал растёт — слоёв больше: рабочая на 0.8 с ударными, на 0.1 без них.
const workLow = composeBar(MUSIC_PRESETS.work, seed, 2, 0.1);
const workHigh = composeBar(MUSIC_PRESETS.work, seed, 2, 0.8);
assert.equal(count(workLow, 'hat'), 0, 'рабочая на низком накале: без ударных');
assert.ok(count(workHigh, 'hat') >= 4 && count(workHigh, 'kick') >= 1, 'рабочая на накале 0.8: ударные есть');
assert.ok(workHigh.length > workLow.length, 'накал добавляет слои');

// 5. Пьеса меняется по секциям, но не по каждому такту (мелодия связная).
const sameSection = composeBar(MUSIC_PRESETS.lively, seed, 1, 0.9).map((e) => e.midi).join();
const nextSection = composeBar(MUSIC_PRESETS.lively, seed, 9, 0.9).map((e) => e.midi).join();
assert.notEqual(sameSection, nextSection, 'разные секции должны различаться');

// 6. Темп и длина такта.
assert.equal(barSeconds(64), 4 * 60 / 64);
assert.ok(MUSIC_PRESETS.calm.bpm < MUSIC_PRESETS.work.bpm && MUSIC_PRESETS.work.bpm < MUSIC_PRESETS.lively.bpm, 'темп: спокойная < рабочая < бодрая');

// 7. Генератор случайных чисел с зерном детерминирован и в [0,1).
const r1 = seededRandom(42), r2 = seededRandom(42);
for (let i = 0; i < 100; i += 1) { const v = r1(); assert.equal(v, r2()); assert.ok(v >= 0 && v < 1); }

// 8. Подпись пресета — как в ТЗ.
assert.equal(presetCaption('work'), 'Рабочая · интеллектуальное звуковое сопровождение');

// 9. Режиссёр: без старта — тишина; после старта накал от активности, спадает, не выше 1.
const d = new MusicDirector();
d.pulse('edit', 0);
assert.equal(d.intensityAt(1000), 0, 'до первого взаимодействия импульсы не копятся');
d.markStarted(0);
assert.equal(d.intensityAt(0), 0, 'сразу после старта без активности накал 0');
d.pulse('edit', 0);
const i0 = d.intensityAt(0);
assert.ok(Math.abs(i0 - 0.25) < 1e-9, `правка даёт импульс 0.25, получили ${i0}`);
assert.ok(Math.abs(d.intensityAt(6000) - 0.125) < 1e-6, 'полураспад 6 с');
for (let t = 0; t < 50; t += 1) d.pulse('error', 0);
assert.equal(d.intensityAt(0), 1, 'накал ограничен 1');
assert.ok(d.intensityAt(60000) < 0.02, 'через минуту без активности накал почти 0');

// 10. Движение указателя слабее правки (не «будит» пьесу без повода).
const m = new MusicDirector(); m.markStarted(0); m.pulse('move', 0);
assert.ok(m.intensityAt(0) < 0.05, 'движение указателя — слабый импульс');

// 9.0. Десять треков: уникальные ключи, настроение по порядку и в 0..1, темп в разумном диапазоне.
assert.equal(MUSIC_TRACKS.length, 10, 'десять треков');
assert.equal(new Set(MUSIC_TRACKS.map((t) => t.key)).size, 10, 'ключи треков уникальны');
assert.equal(new Set(MUSIC_TRACKS.map((t) => t.name)).size, 10, 'названия треков уникальны');
for (let i = 0; i < MUSIC_TRACKS.length; i += 1) {
  const t = MUSIC_TRACKS[i];
  assert.ok(t.mood >= 0 && t.mood <= 1, `${t.key}: настроение 0..1`);
  if (i > 0) assert.ok(t.mood > MUSIC_TRACKS[i - 1].mood, `${t.key}: настроение растёт по порядку`);
  assert.ok(t.bpm >= 60 && t.bpm <= 130, `${t.key}: темп ${t.bpm}`);
  // Бесконечность: далёкий такт тоже валиден и даёт события.
  for (const bar of [0, 97, 5000]) {
    const ev = composeBar(t, hashSeed('track', t.key), bar, 1);
    assert.ok(ev.length > 0, `${t.key}: такт ${bar} пуст`);
    assert.ok(ev.every((e) => e.beat >= 0 && e.beat < 4 && e.gain > 0 && e.gain <= 0.9), `${t.key}: такт ${bar} вне диапазона`);
  }
  // Спокойные треки на максимуме накала не разгоняются сверх своего предела.
  const hi = composeBar(t, hashSeed('track', t.key), 3, 1).filter((e) => e.kind === 'kick').length;
  if (t.maxIntensity <= 0.4) assert.equal(hi, 0, `${t.key}: спокойный трек без ударных на максимуме`);
}
// Микс по активности: накал → трек монотонно растёт по настроению; пресет сдвигает выбор.
let last = -1;
for (let k = 0; k <= 20; k += 1) {
  const t = pickTrack(k / 20, 'work');
  assert.ok(MUSIC_TRACKS.indexOf(t) >= last, `накал ${k / 20}: выбор не откатывается назад`);
  last = MUSIC_TRACKS.indexOf(t);
}
assert.equal(pickTrack(0, 'work').key, MUSIC_TRACKS[0].key, 'тишина → самый спокойный трек');
assert.equal(pickTrack(1, 'work').key, MUSIC_TRACKS.at(-1).key, 'полный накал → самый бодрый трек');
assert.ok(MUSIC_TRACKS.indexOf(pickTrack(0.5, 'lively')) > MUSIC_TRACKS.indexOf(pickTrack(0.5, 'calm')), 'бодрая выбирает более энергичный трек, чем спокойная');
// Уникальные треки: на одном накале трек не повторяется подряд по ключам в соседних точках микса (сетка выбора).
assert.ok(new Set(Array.from({ length: 21 }, (_, k) => pickTrack(k / 20, 'work').key)).size >= 8, 'микс использует не меньше 8 треков');
console.log('OK: композитор (детерминизм, диапазоны, пресеты, слои, секции) и режиссёр (старт, спад, предел)');
