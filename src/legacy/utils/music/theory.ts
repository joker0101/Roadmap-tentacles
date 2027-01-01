'use client';
/**
 * 9.0 · Музыка для работы: теория без WebAudio (чистые функции, тестируются в Node).
 * Подходы (по открытым материалам по ambient/work-music): медленный гармонический ритм (аккорд на 2 такта),
 * открытые аккорды с плавным голосоведением (каждый голос двигается на малый интервал), без доминантового
 * тяготения (нет V7→I), модальные краски (lydian, dorian, sus2), темп 60–84 уд/мин, редкая певучая мелодия.
 * Код не взят ни из одного проекта: всё написано заново.
 */

export type MusicMood = 'calm' | 'work';
export type MusicPresetId = MusicMood;

export interface MusicPresetInfo {
  name: string;
  /** Типичный темп для подписи в меню, уд/мин. */
  bpm: number;
  caption: string;
  /** Накал: сдвиг поверх активности пользователя (спокойная — тише, рабочая — чуть плотнее). */
  offset: number;
  tempo: readonly [number, number];
}

export const MUSIC_PRESETS: Record<MusicPresetId, MusicPresetInfo> = {
  calm: { name: 'Спокойная', bpm: 64, caption: 'для чтения и обдумывания', offset: -0.25, tempo: [60, 68] },
  work: { name: 'Рабочая', bpm: 76, caption: 'для набора и правок', offset: 0.15, tempo: [70, 84] },
};
export const MUSIC_PRESET_ORDER: MusicPresetId[] = ['calm', 'work'];

export function presetCaption(id: MusicPresetId): string {
  return `${MUSIC_PRESETS[id].name} · интеллектуальное звуковое сопровождение`;
}

export const BEATS_PER_BAR = 4;
export const BARS_PER_CHORD = 2;

// --- случайность: детерминированная, по зерну -------------------------------------

export function hashSeed(...parts: Array<string | number>): number {
  let h = 2166136261;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= 0x9e3779b9; h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32: маленький и предсказуемый генератор. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function midiToHz(m: number): number {
  return 440 * 2 ** ((m - 69) / 12);
}

export const NOTE_NAMES = ['До', 'До♯', 'Ре', 'Ре♯', 'Ми', 'Фа', 'Фа♯', 'Соль', 'Соль♯', 'Ля', 'Ля♯', 'Си'];

// --- аккорды -------------------------------------------------------------------

/** Состав аккорда в полутонах от корня. Первые четыре тона — опорные (для открытого голоса). */
const QUALITY = {
  maj9: [0, 4, 7, 11, 14],
  min9: [0, 3, 7, 10, 14],
  sus2: [0, 2, 7, 9, 14],
  lydian: [0, 4, 7, 11, 18],
  min11: [0, 3, 7, 10, 17],
} as const;
type Quality = keyof typeof QUALITY;

const QUALITY_NAME: Record<Quality, string> = {
  maj9: 'maj9', min9: 'm9', sus2: 'sus2', lydian: 'maj7♯11', min11: 'm11',
};

/** Прогрессии: смещение корня от тоники (полутоны) и качество. Без V7→I. */
const PROGRESSIONS: ReadonlyArray<ReadonlyArray<readonly [number, Quality]>> = [
  [[0, 'maj9'], [5, 'maj9'], [9, 'min9'], [5, 'sus2']],
  [[0, 'sus2'], [10, 'lydian'], [5, 'maj9'], [0, 'maj9']],
  [[0, 'min9'], [8, 'lydian'], [10, 'maj9'], [0, 'min11']],
  [[0, 'lydian'], [7, 'sus2'], [9, 'min9'], [5, 'maj9']],
  [[0, 'min9'], [5, 'min11'], [10, 'maj9'], [0, 'min9']],
  [[0, 'maj9'], [9, 'min9'], [2, 'min9'], [7, 'sus2']],
];

export interface Chord {
  name: string;
  /** Тоны открытого голоса (MIDI), по возрастанию, 48..72. */
  midi: number[];
}

export interface Piece {
  seed: number;
  mood: MusicMood;
  bpm: number;
  keyPc: number;
  chords: Chord[];
  /** Тоны, из которых берётся мелодия (pitch classes). */
  melodyPcs: number[];
  /** Название для подписи интерфейса. */
  title: string;
  /** Длина пьесы в тактах. */
  bars: number;
}

function nearestMidi(pc: number, target: number): number {
  let d = (((pc - target) % 12) + 12) % 12;
  if (d > 6) d -= 12;
  return target + d;
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  const out: T[][] = [];
  items.forEach((x, i) => {
    const rest = items.filter((_, j) => j !== i);
    for (const p of permutations(rest)) out.push([x, ...p]);
  });
  return out;
}

/**
 * Голоса ведутся к ближайшим тонам: перебираются все назначения тонов аккорда голосам (не больше 24),
 * выбирается то, при котором суммарное движение голосов минимально. Скачки — не больше квинты.
 */
function voiceChord(prev: number[] | null, pcs: number[]): number[] {
  let out: number[];
  if (!prev) {
    out = pcs.map((pc) => nearestMidi(pc, 58));
  } else {
    let bestCost = Infinity;
    out = [];
    for (const order of permutations(pcs)) {
      const cand = order.map((pc, i) => nearestMidi(pc, prev[i]));
      const cost = cand.reduce((acc, m, i) => acc + Math.abs(m - prev[i]), 0);
      if (cost < bestCost) { bestCost = cost; out = cand; }
    }
  }
  return out
    .map((m) => { let x = m; while (x < 48) x += 12; while (x > 72) x -= 12; return x; })
    .sort((a, b) => a - b);
}

export function planPiece(seed: number, mood: MusicMood): Piece {
  const rnd = seededRandom(hashSeed('piece', seed));
  const [lo, hi] = MUSIC_PRESETS[mood].tempo;
  const bpm = Math.round(lo + rnd() * (hi - lo));
  const keyPc = Math.floor(rnd() * 12);
  const prog = PROGRESSIONS[Math.floor(rnd() * PROGRESSIONS.length)];
  const chords: Chord[] = [];
  const melody = new Set<number>();
  let prev: number[] | null = null;
  // Прогрессия проходит дважды: 8 аккордов, 16 тактов.
  for (let pass = 0; pass < 2; pass += 1) {
    for (const [off, q] of prog) {
      const intervals = QUALITY[q];
      const root = (keyPc + off) % 12;
      const pcsAll = [...new Set(intervals.map((iv) => (root + iv) % 12))];
      pcsAll.forEach((pc) => melody.add(pc));
      const voicePcs = pcsAll.slice(0, 4);
      prev = voiceChord(prev, voicePcs);
      chords.push({ name: `${NOTE_NAMES[root]} ${QUALITY_NAME[q]}`, midi: prev });
    }
  }
  return {
    seed,
    mood,
    bpm,
    keyPc,
    chords,
    melodyPcs: [...melody].sort((a, b) => a - b),
    title: `${NOTE_NAMES[keyPc]} · ${bpm} уд/мин`,
    bars: chords.length * BARS_PER_CHORD,
  };
}

// --- такт --------------------------------------------------------------------

export type NoteKind = 'pad' | 'piano' | 'sub';

export interface NoteEvent {
  kind: NoteKind;
  midi: number;
  /** Доля внутри такта (в ударах), может быть дробной. */
  beat: number;
  /** Длительность в ударах (для тона пэда и сабы; у пианино затухание задаёт синтез). */
  beats: number;
  /** Относительная громкость ноты (0..1). */
  level: number;
}

export interface BarPlan {
  bar: number;
  chordIndex: number;
  /** Громкость слоя пэдов (линейная), меняется плавно между тактами. */
  padLevel: number;
  /** Срез фильтра пэдов, Гц. */
  cutoffHz: number;
  /** Уровень «воздуха» (тихий шум), линейный. */
  airLevel: number;
  events: NoteEvent[];
}

/** Накал: 0 — тихо и спокойно, 1 — плотнее и ярче (в пределах серьёзного звучания). */
export function clampIntensity(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}

export function planBar(piece: Piece, bar: number, intensity: number): BarPlan {
  const I = clampIntensity(intensity);
  const chordIndex = Math.floor(bar / BARS_PER_CHORD) % piece.chords.length;
  const chord = piece.chords[chordIndex];
  const events: NoteEvent[] = [];
  const rnd = seededRandom(hashSeed(piece.seed, bar, 'bar'));

  // Пэды: на первом такте аккорда, звучат два такта (длинная атака, плавный переход).
  if (bar % BARS_PER_CHORD === 0) {
    for (const m of chord.midi) events.push({ kind: 'pad', midi: m, beat: 0, beats: BEATS_PER_BAR * BARS_PER_CHORD, level: 1 });
  }
  // Суб-бас: редко, раз в четыре такта, только на опорном тоне первого аккорда пары.
  if (bar % 4 === 0 && chordIndex % 2 === 0) {
    let sub = chord.midi[0] - 12;
    while (sub > 45) sub -= 12;
    events.push({ kind: 'sub', midi: sub, beat: 0, beats: 7, level: 0.7 });
  }
  // Пианино: одна-три редкие ноты, между ними не меньше одного удара.
  const want = I < 0.35 ? (rnd() < 0.5 ? 1 : 2) : (rnd() < 0.4 ? 2 : 3);
  const candidates = [0, 1, 2, 3, 1.5, 2.5, 3.5];
  for (let i = candidates.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const beats: number[] = [];
  for (const b of candidates) {
    if (beats.length >= want) break;
    if (beats.every((x) => Math.abs(x - b) >= 1)) beats.push(b);
  }
  beats.sort((a, b) => a - b);
  const anchor = Math.min(76, Math.max(62, chord.midi[chord.midi.length - 1] + 12));
  const pool: number[] = [];
  for (let m = 62; m <= 79; m += 1) if (piece.melodyPcs.includes(m % 12)) pool.push(m);
  pool.sort((a, b) => Math.abs(a - anchor) - Math.abs(b - anchor));
  for (const b of beats) {
    const r = rnd();
    // Ступенями: чаще ближайший тон, реже следующий; скачков нет.
    const pick = r < 0.6 ? 0 : r < 0.9 ? 1 : 2;
    const midi = pool[Math.min(pick, pool.length - 1)];
    events.push({ kind: 'piano', midi, beat: b, beats: 3, level: 0.14 + 0.05 * I });
  }

  return {
    bar,
    chordIndex,
    padLevel: 0.2 + 0.05 * I,
    cutoffHz: 650 + 600 * I,
    airLevel: 0.012 + 0.006 * I,
    events,
  };
}

// --- накал по активности пользователя ----------------------------------------

export type ActivityKind = 'key' | 'press' | 'move' | 'wheel' | 'edit' | 'error';

/** Вклад действия в накал. Движение мыши почти не считается: чтение — это спокойно. */
const WEIGHT: Record<ActivityKind, number> = { key: 0.5, press: 0.6, move: 0.04, wheel: 0.12, edit: 1, error: 0.3 };
const HALF_LIFE_S = 25;
const SCALE = 4;

/** Трекер активности: затухающая сумма действий. Чистая функция времени — тестируется без браузера. */
export class MoodTracker {
  private level = 0;
  private at = 0;

  private decayTo(nowMs: number) {
    if (this.at && nowMs > this.at) {
      this.level *= Math.pow(0.5, (nowMs - this.at) / 1000 / HALF_LIFE_S);
    }
    this.at = nowMs;
  }

  pulse(kind: ActivityKind, nowMs: number) {
    this.decayTo(nowMs);
    this.level += WEIGHT[kind];
  }

  /** Накал 0..1: монотонно растёт с активностью и затухает в покое. */
  intensityAt(nowMs: number): number {
    const at = this.at;
    const decayed = at && nowMs > at ? this.level * Math.pow(0.5, (nowMs - at) / 1000 / HALF_LIFE_S) : this.level;
    return 1 - Math.exp(-decayed / SCALE);
  }
}
