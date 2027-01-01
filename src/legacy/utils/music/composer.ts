/**
 * 8.2.6 §7 · Композитор «Tentacles Pulse» (собственная реализация, без кода и файлов из lord-of-shadows).
 * Чистая логика: (пресет, зерно, номер такта, накал 0..1) → ноты такта на сетке шестнадцатых.
 * Одно зерно = одна пьеса. Пьеса бесконечна: каждые 8 тактов — новая прогрессия, басовый рисунок и
 * мотив; каждые 4 такта — фраза «вопрос-ответ» мелодии.
 */

export type MusicPresetId = 'calm' | 'work' | 'lively';

export interface MusicPreset {
  id: MusicPresetId;
  name: string;
  bpm: number;
  /** Ступени лада в полутонах от тоники. */
  scale: readonly number[];
  /** Степени аккордов, по одной на такт (цикл из 4 тактов). */
  progression: readonly number[];
  /** Накал, с которого звучат слои (ниже — тишина в этом слое). */
  drumsFrom: number;
  bassFrom: number;
  arpFrom: number;
  leadFrom: number;
  /** Верхний предел накала (спокойный пресет не разгоняется). */
  maxIntensity: number;
  /** Доли ревербератора и дилэя в посылах (для движка). */
  reverb: number;
  delay: number;
  /** Громкость слоёв (множитель, для баланса). */
  level: number;
}

export const MUSIC_PRESETS: Record<MusicPresetId, MusicPreset> = {
  calm: {
    id: 'calm', name: 'Спокойная', bpm: 78, scale: [0, 2, 3, 5, 7, 9, 10], progression: [0, 6, 5, 6],
    drumsFrom: 9, bassFrom: 0.15, arpFrom: 9, leadFrom: 0.25, maxIntensity: 0.35, reverb: 0.45, delay: 0.15, level: 0.8,
  },
  work: {
    id: 'work', name: 'Рабочая', bpm: 96, scale: [0, 2, 3, 5, 7, 8, 10], progression: [0, 5, 6, 4],
    drumsFrom: 0.45, bassFrom: 0.2, arpFrom: 0.3, leadFrom: 0.55, maxIntensity: 0.8, reverb: 0.3, delay: 0.3, level: 1,
  },
  lively: {
    id: 'lively', name: 'Бодрая', bpm: 112, scale: [0, 1, 3, 5, 7, 8, 10], progression: [0, 1, 5, 6],
    drumsFrom: 0.3, bassFrom: 0.2, arpFrom: 0.25, leadFrom: 0.4, maxIntensity: 1, reverb: 0.22, delay: 0.25, level: 1.1,
  },
};

export const MUSIC_PRESET_ORDER: MusicPresetId[] = ['calm', 'work', 'lively'];

export type MusicEventKind = 'kick' | 'snare' | 'hat' | 'bass' | 'pad' | 'arp' | 'lead';

export interface MusicEvent {
  kind: MusicEventKind;
  /** Смещение от начала такта в долях (1 доля = четверть; сетка — шестнадцатые = 0.25). */
  beat: number;
  /** Длительность в долях. */
  dur: number;
  /** MIDI-нота (для pad/bass/arp/lead) или 0. */
  midi: number;
  /** Громкость 0..1 (движок умножает на общий уровень). */
  gain: number;
}

const BEATS = 4;
const STEPS = 16;
const SECTION = 8;
const PHRASE = 4;

/** Детерминированный хеш строки и чисел (FNV-1a). */
export function hashSeed(...parts: Array<string | number>): number {
  let h = 2166136261;
  const s = parts.join('|');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Генератор случайных чисел с зерном (mulberry32). */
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

/** Степень лада → MIDI-нота (база — ля 2), с переносом по октавам. */
function degreeMidi(scale: readonly number[], deg: number, base: number): number {
  const n = scale.length;
  const idx = ((deg % n) + n) % n;
  return base + scale[idx] + 12 * Math.floor(deg / n);
}

/** Длина бара в секундах. */
export function barSeconds(bpm: number): number {
  return (60 / bpm) * BEATS;
}

const BASS_PATTERNS: Array<Array<[number, number]>> = [
  [[0, 2], [3, 1], [6, 2], [8, 2], [11, 1], [14, 2]],
  [[0, 1], [2, 1], [4, 2], [8, 1], [10, 1], [12, 2], [15, 1]],
  [[0, 3], [6, 1], [8, 2], [12, 2], [14, 1]],
];

/** Такт: ноты на сетке шестнадцатых. Накал включает слои по порогам пресета. */
/** Звучание трека: всё, что нужно композитору (без id пресета). */
export type TrackSound = Omit<MusicPreset, 'id'>;

/** 9.0: трек — бесконечная пьеса со своим настроением (0 = тихая, 1 = максимум). Треки смешиваются по активности. */
export interface MusicTrack extends TrackSound {
  /** Стабильный id (для seed и тестов). */
  key: string;
  name: string;
  /** Настроение 0..1: к какому накалу относится трек. */
  mood: number;
}

const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const AEOLIAN = [0, 2, 3, 5, 7, 8, 10];
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10];
const MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10];
const PENTA_MINOR = [0, 3, 5, 7, 10];

/** Десять треков: от тумана до «пика продуктивности». Спокойные — без ударных и с мягкими слоями. */
export const MUSIC_TRACKS: MusicTrack[] = [
  { key: 'fog', name: 'Туман над водой', mood: 0.05, bpm: 68, scale: DORIAN, progression: [0, 6, 5, 6], drumsFrom: 1.01, bassFrom: 0.3, arpFrom: 1.01, leadFrom: 0.35, maxIntensity: 0.3, reverb: 0.6, delay: 0.2, level: 0.7 },
  { key: 'harbor', name: 'Тихая гавань', mood: 0.15, bpm: 74, scale: PENTA_MINOR, progression: [0, 5, 3, 4], drumsFrom: 1.01, bassFrom: 0.3, arpFrom: 0.9, leadFrom: 0.4, maxIntensity: 0.35, reverb: 0.55, delay: 0.2, level: 0.72 },
  { key: 'blueprint', name: 'Ночной чертёж', mood: 0.27, bpm: 82, scale: AEOLIAN, progression: [0, 5, 2, 6], drumsFrom: 0.8, bassFrom: 0.2, arpFrom: 0.7, leadFrom: 0.5, maxIntensity: 0.4, reverb: 0.45, delay: 0.18, level: 0.75 },
  { key: 'coffee', name: 'Кофе и код', mood: 0.37, bpm: 90, scale: DORIAN, progression: [0, 3, 4, 0], drumsFrom: 0.6, bassFrom: 0.2, arpFrom: 0.6, leadFrom: 0.5, maxIntensity: 0.55, reverb: 0.35, delay: 0.22, level: 0.8 },
  { key: 'focus', name: 'Фокус', mood: 0.46, bpm: 96, scale: MIXOLYDIAN, progression: [0, 4, 5, 3], drumsFrom: 0.5, bassFrom: 0.2, arpFrom: 0.55, leadFrom: 0.55, maxIntensity: 0.6, reverb: 0.32, delay: 0.24, level: 0.82 },
  { key: 'glass', name: 'Стеклянный город', mood: 0.54, bpm: 102, scale: PHRYGIAN, progression: [0, 1, 5, 6], drumsFrom: 0.5, bassFrom: 0.2, arpFrom: 0.5, leadFrom: 0.55, maxIntensity: 0.65, reverb: 0.3, delay: 0.25, level: 0.82 },
  { key: 'tide', name: 'Прилив', mood: 0.62, bpm: 108, scale: AEOLIAN, progression: [0, 5, 6, 4], drumsFrom: 0.45, bassFrom: 0.2, arpFrom: 0.45, leadFrom: 0.5, maxIntensity: 0.8, reverb: 0.28, delay: 0.26, level: 0.84 },
  { key: 'neon', name: 'Неон', mood: 0.71, bpm: 114, scale: DORIAN, progression: [0, 6, 5, 6], drumsFrom: 0.4, bassFrom: 0.2, arpFrom: 0.4, leadFrom: 0.45, maxIntensity: 0.9, reverb: 0.26, delay: 0.26, level: 0.9 },
  { key: 'storm', name: 'Грозовой фронт', mood: 0.8, bpm: 120, scale: PHRYGIAN, progression: [0, 1, 5, 6], drumsFrom: 0.35, bassFrom: 0.2, arpFrom: 0.35, leadFrom: 0.42, maxIntensity: 0.95, reverb: 0.24, delay: 0.25, level: 0.92 },
  { key: 'peak', name: 'Пик продуктивности', mood: 0.92, bpm: 126, scale: AEOLIAN, progression: [0, 5, 2, 6], drumsFrom: 0.3, bassFrom: 0.2, arpFrom: 0.3, leadFrom: 0.4, maxIntensity: 1, reverb: 0.22, delay: 0.25, level: 0.95 },
];

/** Сдвиг настроения пресета: спокойная смещает выбор трека вниз, бодрая — вверх. */
export const MUSIC_TRACK_BIAS: Record<MusicPresetId, number> = { calm: -0.2, work: 0, lively: 0.2 };

/** Трек, который подходит накалу с учётом пресета: ближайший по настроению. */
export function pickTrack(intensity: number, presetId: MusicPresetId, tracks: readonly MusicTrack[] = MUSIC_TRACKS): MusicTrack {
  const target = Math.max(0, Math.min(1, intensity + MUSIC_TRACK_BIAS[presetId]));
  let best = tracks[0];
  for (const t of tracks) if (Math.abs(t.mood - target) < Math.abs(best.mood - target)) best = t;
  return best;
}

export function composeBar(preset: TrackSound, seed: number, bar: number, intensity: number): MusicEvent[] {
  const level = Math.max(0, Math.min(preset.maxIntensity, intensity));
  const section = Math.floor(bar / SECTION);
  const sectionRand = seededRandom(hashSeed(seed, 'section', section));
  const bassPattern = BASS_PATTERNS[Math.floor(sectionRand() * BASS_PATTERNS.length)];
  const base = 45 + (sectionRand() < 0.5 ? 0 : 2); // ля 2 или си 2: баса хватает, регистр не «гудит»
  const inBar = bar % preset.progression.length;
  const chordDeg = preset.progression[inBar];
  const r = seededRandom(hashSeed(seed, 'bar', bar));
  const k = preset.level;
  const events: MusicEvent[] = [];
  const at = (step: number) => step / 4;

  // Пэд: аккорд из трёх степеней на весь такт — основа звучания.
  for (const step of [0, 2, 4]) {
    events.push({ kind: 'pad', beat: 0, dur: BEATS, midi: degreeMidi(preset.scale, chordDeg + step, base + 12), gain: 0.11 * k });
  }

  // Бас: рисунок секции; на высоком накале добавляется октавный «пульс».
  if (level >= preset.bassFrom) {
    for (const [step, len] of bassPattern) {
      const deg = step === 0 || step === 8 ? chordDeg : chordDeg + (r() < 0.5 ? 2 : 4);
      events.push({ kind: 'bass', beat: at(step), dur: at(len), midi: degreeMidi(preset.scale, deg, base), gain: 0.42 * k });
    }
    if (level >= 0.7) {
      for (const step of [2, 6, 10, 14]) events.push({ kind: 'bass', beat: at(step), dur: 0.22, midi: degreeMidi(preset.scale, chordDeg, base + 12), gain: 0.34 * k });
    }
  }

  // Ударные: четыре на пол, рабочий бит, на высоком накале — синкопа и открытые хэты.
  if (level >= preset.drumsFrom) {
    for (const step of [0, 4, 8, 12]) events.push({ kind: 'kick', beat: at(step), dur: 0.5, midi: 0, gain: 0.9 });
    if (level >= preset.drumsFrom + 0.25) events.push({ kind: 'kick', beat: at(14), dur: 0.4, midi: 0, gain: 0.8 });
    if (level >= 0.85) events.push({ kind: 'kick', beat: at(6), dur: 0.4, midi: 0, gain: 0.6 });
    for (const step of [4, 12]) events.push({ kind: 'snare', beat: at(step), dur: 0.3, midi: 0, gain: 0.62 });
    const hatStep = level >= 0.7 ? 1 : 2;
    for (let s = 0; s < STEPS; s += hatStep) {
      const accent = s % 4 === 2 ? 0.38 : 0.24;
      events.push({ kind: 'hat', beat: at(s) + (s % 2 ? 0.04 : 0), dur: 0.1, midi: 0, gain: accent * (0.7 + 0.6 * level) });
    }
  }

  // Арпеджио: шестнадцатые по аккорду, плотность растёт с накалом.
  if (level >= preset.arpFrom) {
    const cells = [0, 1, 2, 1, 0, 2, 1, 2];
    const every = level >= 0.7 ? 1 : 2;
    for (let s = 0, i = 0; s < STEPS; s += every, i += 1) {
      if (level < 0.6 && r() < 0.3) continue;
      const deg = chordDeg + cells[i % cells.length];
      events.push({ kind: 'arp', beat: at(s), dur: at(every) * 0.8, midi: degreeMidi(preset.scale, deg, base + 12), gain: 0.08 * k });
    }
  }

  // Мелодия: мотив фразы из четырёх тактов; ответ во втором такте фразы.
  const phraseIndex = Math.floor(bar / PHRASE);
  if (level >= preset.leadFrom) {
    const pr = seededRandom(hashSeed(seed, 'phrase', phraseIndex));
    const posInPhrase = bar % PHRASE;
    if (posInPhrase === 0 || posInPhrase === 2) {
      const contour = [0, 2, 1, 3].map((o) => o + Math.floor(pr() * 2));
      const steps = posInPhrase === 0 ? [0, 6, 10, 12] : [0, 4, 8, 14];
      steps.forEach((s, i) => {
        const deg = chordDeg + contour[i] + (posInPhrase === 2 ? 1 : 0);
        const len = i === steps.length - 1 ? 3 : 2;
        events.push({ kind: 'lead', beat: at(s), dur: at(len), midi: degreeMidi(preset.scale, deg, base + 12), gain: 0.13 * k });
      });
    }
  }
  return events;
}

/** Имя пресета для строки «бегущей строки». */
export function presetCaption(id: MusicPresetId): string {
  return `${MUSIC_PRESETS[id].name} · интеллектуальное звуковое сопровождение`;
}
