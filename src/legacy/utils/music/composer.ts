/**
 * 8.2.6 §7 · Композитор «Tentacles Ambient» (собственная реализация, без кода и файлов из lord-of-shadows).
 * Чистая логика: (пресет, зерно, номер такта, накал 0..1) → ноты такта. Без AudioContext, поэтому тестируется в Node.
 * Одно зерно = одна и та же пьеса; пьеса бесконечна: каждые 8 тактов — новая прогрессия и вариации мелодии.
 */

export type MusicPresetId = 'calm' | 'work' | 'lively';

export interface MusicPreset {
  id: MusicPresetId;
  name: string;
  bpm: number;
  /** Ступени лада в полутонах от тоники. */
  scale: readonly number[];
  /** Аккорды — степени лада (0-based), по одному на такт, цикл 4 такта. */
  progression: readonly number[];
  /** Сильная доля ударных: 0 — без ударных. */
  drumsFrom: number;
  /** Накал, ниже которого арпеджио молчит. */
  arpFrom: number;
  /** Верхний предел накала (спокойные пресеты не разгоняются). */
  maxIntensity: number;
}

export const MUSIC_PRESETS: Record<MusicPresetId, MusicPreset> = {
  calm: { id: 'calm', name: 'Спокойная', bpm: 64, scale: [0, 2, 4, 7, 9], progression: [0, 3, 4, 0], drumsFrom: 9, arpFrom: 0.5, maxIntensity: 0.35 },
  work: { id: 'work', name: 'Рабочая', bpm: 92, scale: [0, 2, 3, 5, 7, 9, 10], progression: [0, 5, 3, 4], drumsFrom: 0.55, arpFrom: 0.3, maxIntensity: 0.75 },
  lively: { id: 'lively', name: 'Бодрая', bpm: 118, scale: [0, 2, 4, 5, 7, 9, 11], progression: [0, 4, 5, 3], drumsFrom: 0.4, arpFrom: 0.2, maxIntensity: 1 },
};

export const MUSIC_PRESET_ORDER: MusicPresetId[] = ['calm', 'work', 'lively'];

export interface MusicEvent {
  kind: 'pad' | 'bass' | 'arp' | 'hat' | 'kick';
  /** Смещение от начала такта в долях (1 доля = 1 удар). */
  beat: number;
  /** Длительность в долях. */
  dur: number;
  /** MIDI-нота (для pad/bass/arp) или 0. */
  midi: number;
  gain: number;
}

const BEATS = 4;
const SECTION = 8;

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

/** Степень лада → MIDI-нота относительно тоники 57 (A3), с переносом по октавам. */
function degreeMidi(scale: readonly number[], deg: number, base: number): number {
  const n = scale.length;
  const idx = ((deg % n) + n) % n;
  const octave = Math.floor(deg / n);
  return base + scale[idx] + 12 * octave;
}

/** Длина бара в секундах. */
export function barSeconds(bpm: number): number {
  return (60 / bpm) * BEATS;
}

/**
 * Ноты одного такта. `bar` — номер такта с начала пьесы; `intensity` — накал 0..1 от режиссёра.
 * Накал ограничивает пресет (maxIntensity), поэтому спокойные пресеты не звучат как бой.
 */
export function composeBar(preset: MusicPreset, seed: number, bar: number, intensity: number): MusicEvent[] {
  const level = Math.max(0, Math.min(preset.maxIntensity, intensity));
  const section = Math.floor(bar / SECTION);
  const sectionRand = seededRandom(hashSeed(seed, 'section', section));
  // Смещение тоники на каждом круге секции: та же мелодия, но в другом регистре.
  const shift = sectionRand() < 0.5 ? 0 : 2;
  const base = 57 + shift;
  const inBar = bar % preset.progression.length;
  const chordDeg = preset.progression[inBar];
  const r = seededRandom(hashSeed(seed, 'bar', bar));
  const events: MusicEvent[] = [];

  // Пэд: аккорд из трёх степеней, длинный, мягкий.
  for (const step of [0, 2, 4]) {
    events.push({ kind: 'pad', beat: 0, dur: BEATS, midi: degreeMidi(preset.scale, chordDeg + step, base), gain: 0.16 });
  }
  // Бас: корень на сильной доле, полутон-пасс на третьей доле изредка.
  if (level >= 0.2) {
    events.push({ kind: 'bass', beat: 0, dur: 1.8, midi: degreeMidi(preset.scale, chordDeg, base - 12), gain: 0.22 });
    if (level >= 0.5 && r() < 0.5) {
      events.push({ kind: 'bass', beat: 2, dur: 0.9, midi: degreeMidi(preset.scale, chordDeg + 1, base - 12), gain: 0.16 });
    }
  }
  // Арпеджио: восьмые по аккорду; плотность растёт с накалом.
  if (level >= preset.arpFrom) {
    const steps = [0, 1, 2, 1, 0, 2, 1, 2];
    const step = level >= 0.7 ? 0.5 : 1;
    for (let i = 0; i * step < BEATS; i += 1) {
      if (level < 0.7 && r() < 0.25) continue;
      events.push({ kind: 'arp', beat: i * step, dur: step * 0.9, midi: degreeMidi(preset.scale, chordDeg + steps[i % steps.length], base + 12), gain: 0.1 });
    }
  }
  // Мелодия-пауза: одна короткая «фраза» на второй половине такта.
  if (level >= Math.max(0.3, preset.arpFrom) && r() < 0.6) {
    const deg = chordDeg + 2 + Math.floor(r() * 3);
    events.push({ kind: 'arp', beat: 2 + r() * 1.5, dur: 1.2, midi: degreeMidi(preset.scale, deg, base + 12), gain: 0.12 });
  }
  // Ударные: только на накале выше порога пресета.
  if (level >= preset.drumsFrom) {
    for (let b = 0; b < BEATS; b += 1) {
      events.push({ kind: 'hat', beat: b + 0.5, dur: 0.25, midi: 0, gain: 0.05 });
    }
    if (level >= preset.drumsFrom + 0.2) {
      events.push({ kind: 'kick', beat: 0, dur: 0.4, midi: 0, gain: 0.3 }, { kind: 'kick', beat: 2, dur: 0.4, midi: 0, gain: 0.25 });
    }
  }
  return events;
}

/** Имя пресета для строки «бегущей строки». */
export function presetCaption(id: MusicPresetId): string {
  return `${MUSIC_PRESETS[id].name} · интеллектуальное звуковое сопровождение`;
}
