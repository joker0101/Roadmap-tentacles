// 9.0 · тесты музыки без браузера: детерминизм, диапазоны, голосоведение, гармония, накал.
import assert from 'node:assert/strict';
import { register } from 'tsx/esm/api';
register();
const T = await import('../src/legacy/utils/music/theory.ts');
const { MUSIC_PRESETS, MUSIC_PRESET_ORDER, MoodTracker, hashSeed, planBar, planPiece, clampIntensity } = T;

// 1. Детерминизм: одно зерно — одна пьеса и один такт.
for (const mood of MUSIC_PRESET_ORDER) {
  const a = JSON.stringify(planPiece(42, mood));
  assert.equal(a, JSON.stringify(planPiece(42, mood)), `${mood}: пьеса по зерну повторяется`);
  assert.notEqual(a, JSON.stringify(planPiece(43, mood)), `${mood}: разные зерна дают разные пьесы`);
  const p = planPiece(42, mood);
  assert.equal(JSON.stringify(planBar(p, 5, 0.6)), JSON.stringify(planBar(p, 5, 0.6)), `${mood}: такт повторяется`);
}

// 2. Темп и структура пьесы.
for (const mood of MUSIC_PRESET_ORDER) {
  const [lo, hi] = MUSIC_PRESETS[mood].tempo;
  for (let seed = 0; seed < 60; seed += 1) {
    const p = planPiece(seed, mood);
    assert.ok(p.bpm >= lo && p.bpm <= hi, `${mood}/${seed}: темп ${p.bpm} вне ${lo}…${hi}`);
    assert.ok(p.bpm >= 60 && p.bpm <= 90, `${mood}: темп ${p.bpm} вне ориентира 60–90`);
    assert.equal(p.chords.length, 8, 'восемь аккордов (прогрессия дважды)');
    assert.equal(p.bars, 16, 'шестнадцать тактов на пьесу');
    for (const c of p.chords) {
      assert.equal(c.midi.length, 4, 'четыре голоса в аккорде');
      assert.ok(c.midi.every((m) => m >= 48 && m <= 72), `голос вне 48…72: ${c.midi}`);
      assert.deepEqual([...c.midi].sort((x, y) => x - y), c.midi, 'голоса по возрастанию');
    }
  }
}
assert.ok(MUSIC_PRESETS.calm.tempo[1] <= MUSIC_PRESETS.work.tempo[0], 'спокойная не быстрее рабочей');

// 3. Голосоведение: каждый голос сдвигается не дальше тритона (6 полутонов — это предел ближайшего тона в октаве),
// в среднем около 2 полутонов. Перебор назначений тонов гарантирует минимальное суммарное движение.
for (const mood of MUSIC_PRESET_ORDER) {
  for (let seed = 0; seed < 60; seed += 1) {
    const p = planPiece(seed, mood);
    let total = 0, n = 0, worst = 0;
    for (let i = 1; i < p.chords.length; i += 1) {
      const a = p.chords[i - 1].midi, b = p.chords[i].midi;
      for (let v = 0; v < 4; v += 1) {
        // Ближайший тон голоса в следующем аккорде (голоса могут переставляться на один октавный сдвиг).
        const d = Math.min(...b.map((m) => Math.abs(m - a[v])));
        total += d; n += 1; worst = Math.max(worst, d);
      }
    }
    assert.ok(worst <= 6, `${mood}/${seed}: скачок голоса ${worst} полутонов (больше тритона)`);
    assert.ok(total / n <= 2.6, `${mood}/${seed}: среднее движение голоса ${(total / n).toFixed(2)}`);
  }
}

// 4. Гармония: нет доминантового созвучия (большая терция + малая септима) — значит, нет тяготения V7→I.
for (const mood of MUSIC_PRESET_ORDER) {
  for (let seed = 0; seed < 60; seed += 1) {
    const p = planPiece(seed, mood);
    for (const c of p.chords) {
      const pcs = new Set(c.midi.map((m) => m % 12));
      const root = [...pcs].find((r) => pcs.has((r + 4) % 12) && pcs.has((r + 7) % 12) && pcs.has((r + 10) % 12));
      assert.ok(root === undefined, `${c.name}: доминантовое созвучие (есть большая терция и малая септима)`);
    }
  }
}

// 5. Такт: только пэды, суб, пианино. Ударных и быстрых арпеджио нет.
const KINDS = new Set(['pad', 'piano', 'sub']);
let pianoNotes = 0;
for (const mood of MUSIC_PRESET_ORDER) {
  for (let seed = 0; seed < 12; seed += 1) {
    const p = planPiece(seed, mood);
    for (let bar = 0; bar < p.bars; bar += 1) {
      for (const intensity of [0, 0.3, 0.7, 1]) {
        const plan = planBar(p, bar, intensity);
        assert.ok(plan.events.every((e) => KINDS.has(e.kind)), `неизвестный слой: ${plan.events.map((e) => e.kind)}`);
        const piano = plan.events.filter((e) => e.kind === 'piano');
        pianoNotes += piano.length;
        assert.ok(piano.length >= 1 && piano.length <= 3, `${mood}/${seed}/${bar}: нот пианино ${piano.length}`);
        const beats = piano.map((e) => e.beat).sort((x, y) => x - y);
        for (let i = 1; i < beats.length; i += 1) assert.ok(beats[i] - beats[i - 1] >= 1, `нота пианино ближе удара к соседней: ${beats}`);
        for (const e of piano) {
          assert.ok(e.midi >= 62 && e.midi <= 79, `пианино вне регистра: ${e.midi}`);
          assert.ok(p.melodyPcs.includes(e.midi % 12), `нота ${e.midi} не из ладового набора пьесы`);
        }
        for (const e of plan.events) assert.ok(e.beat >= 0 && e.beat < 4, `доля ${e.beat} вне такта`);
        assert.ok(plan.events.every((e) => e.level >= 0 && e.level <= 1), 'громкость ноты 0..1');
        assert.ok(plan.padLevel >= 0.2 && plan.padLevel <= 0.25, `слой пэдов ${plan.padLevel}`);
        assert.ok(plan.cutoffHz >= 650 && plan.cutoffHz <= 1250, `срез ${plan.cutoffHz}`);
        assert.ok(plan.airLevel > 0 && plan.airLevel < 0.02, `воздух ${plan.airLevel}`);
      }
    }
  }
}
assert.ok(pianoNotes > 0, 'пианино звучит');

// 6. Накал: больше нот и громче слой при высоком накале, но в пределах; значения зажаты в 0..1.
{
  const p = planPiece(7, 'work');
  const lowNotes = planBar(p, 1, 0).events.filter((e) => e.kind === 'piano').length;
  const highNotes = planBar(p, 1, 1).events.filter((e) => e.kind === 'piano').length;
  assert.ok(highNotes >= lowNotes, 'на высоком накале нот не меньше');
  assert.ok(planBar(p, 1, 1).cutoffHz > planBar(p, 1, 0).cutoffHz, 'на высоком накале срез фильтра выше (ярче)');
  assert.equal(clampIntensity(5), 1);
  assert.equal(clampIntensity(-3), 0);
  assert.equal(clampIntensity(NaN), 0);
}

// 7. Трекер активности: покой — тихо; действия поднимают накал; затухает за несколько минут; чтение слабее правок.
{
  const t = new MoodTracker();
  const t0 = 1_000_000;
  assert.equal(t.intensityAt(t0), 0, 'без действий накал 0');
  let prev = 0;
  for (let i = 0; i < 20; i += 1) {
    t.pulse('edit', t0 + i * 500);
    const v = t.intensityAt(t0 + i * 500);
    assert.ok(v >= prev, 'накал растёт с правками');
    prev = v;
  }
  // Затухание: три правки (сумма 3) → накал 1−e^(−3/4) ≈ 0.53; через 25 с сумма 1.5 → ≈ 0.31 (период полураспада).
  const s3 = new MoodTracker();
  for (let i = 0; i < 3; i += 1) s3.pulse('edit', t0);
  const at0 = s3.intensityAt(t0), at25 = s3.intensityAt(t0 + 25_000);
  assert.ok(Math.abs(at0 - (1 - Math.exp(-3 / 4))) < 1e-9, `накал сразу после трёх правок ${at0}`);
  assert.ok(Math.abs(at25 - (1 - Math.exp(-1.5 / 4))) < 1e-6, `через 25 с накал ${at25}`);
  const peak = t.intensityAt(t0 + 10_000);
  assert.ok(t.intensityAt(t0 + 10_000 + 400_000) < 0.01, 'через несколько минут покоя накал почти 0');
  assert.ok(prev > 0.9 && prev <= 1, `после серии правок накал ${prev.toFixed(2)}`);
  // Чтение (движение мыши, прокрутка) — слабее правок.
  const r = new MoodTracker(), w = new MoodTracker();
  for (let i = 0; i < 30; i += 1) { r.pulse('move', t0 + i * 300); r.pulse('wheel', t0 + i * 300); w.pulse('edit', t0 + i * 300); }
  assert.ok(r.intensityAt(t0 + 9000) < w.intensityAt(t0 + 9000), 'чтение спокойнее правок');
}

// 8. Пресеты: «спокойная» тише по накалу, «рабочая» плотнее; порядок кнопок — спокойная, рабочая.
assert.deepEqual(MUSIC_PRESET_ORDER, ['calm', 'work']);
assert.ok(MUSIC_PRESETS.calm.offset < MUSIC_PRESETS.work.offset, 'спокойная ниже по накалу');
assert.equal(typeof hashSeed('x'), 'number');

console.log(`OK: ${MUSIC_PRESET_ORDER.length} пресета, 60 пьес на пресет, голоса и гармония в норме, накал по активности`);
