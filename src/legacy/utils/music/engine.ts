'use client';

/**
 * 9.0 · Движок музыки: жизненный цикл WebAudio, планировщик тактов и накал по активности.
 * AudioContext создаётся лениво — только после первого жеста пользователя. Настройки — в localStorage.
 * Смена пьесы (другая прогрессия и темп) и смена пресета происходят только на границе такта: старые
 * пэды отпускаются, новые нарастают за 3+ с — это и есть кроссфейд. Громкость ограничена лимитером.
 */
import { MUSIC_PRESETS, type ActivityKind, type MusicPresetId, MoodTracker, type Piece, hashSeed, planPiece, clampIntensity } from './theory';
import { type MusicGraph, buildMusicGraph, scheduleBar } from './synth';

export type { ActivityKind, MusicPresetId };

export interface MusicSettings { on: boolean; preset: MusicPresetId; volume: number }
export interface MusicState extends MusicSettings { playing: boolean; /** Название текущей пьесы (тональность и темп). */ track: string }

const KEY = 'tentacles-music-v1';
const DEFAULTS: MusicSettings = { on: true, preset: 'calm', volume: 0.5 };
const LOOKAHEAD_S = 0.2;
const TICK_MS = 50;
/** Постоянная времени сглаживания накала, с. Накал меняется медленно — незаметно для слушателя. */
const INTENSITY_TAU_S = 20;
const FADE_IN_S = 1.5;

function loadSettings(): MusicSettings {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (!raw) return { ...DEFAULTS };
    const v = JSON.parse(raw) as Partial<MusicSettings>;
    return {
      on: typeof v.on === 'boolean' ? v.on : DEFAULTS.on,
      preset: v.preset && MUSIC_PRESETS[v.preset] ? v.preset : DEFAULTS.preset,
      volume: typeof v.volume === 'number' ? Math.min(1, Math.max(0, v.volume)) : DEFAULTS.volume,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

let settings = loadSettings();
let playing = false;
/** Первое взаимодействие уже было: музыка запускается один раз. */
let started = false;
let initialized = false;
const tracker = new MoodTracker();
const listeners = new Set<() => void>();
let snapshot: MusicState = { ...settings, playing, track: '' };

function emit() {
  snapshot = { ...settings, playing, track: piece?.title ?? '' };
  listeners.forEach((l) => l());
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* приватный режим */ }
}

export function subscribeMusic(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function getMusicState(): MusicState { return snapshot; }

// --- WebAudio ----------------------------------------------------------------

let ac: AudioContext | null = null;
let master: GainNode | null = null;
let analyser: AnalyserNode | null = null;
let graph: MusicGraph | null = null;
let timer: number | null = null;

let piece: Piece | null = null;
let bar = 0;
let nextBarAt = 0;
let smoothIntensity = 0.3;
let pieceCount = 0;
let sessionSeed = hashSeed('tentacles', Math.floor(Math.random() * 1e9));
/** Пресет сменился — новая пьеса начнётся на ближайшей границе такта. */
let pendingPiece = false;

const masterLevel = () => settings.volume * 0.9; // лимитер стоит до мастера: пик не выше ~0.8 при громкости 1

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ac) {
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.0001;
    analyser = ac.createAnalyser();
    analyser.fftSize = 64;
    analyser.smoothingTimeConstant = 0.7;
    master.connect(analyser).connect(ac.destination);
    graph = buildMusicGraph(ac, master);
  }
  if (ac.state === 'suspended') void ac.resume();
  return ac;
}

/** Уровни спектра для эквалайзера интерфейса (0..1). Пусто, пока музыка не играет. */
export function musicLevels(out: Float32Array): Float32Array {
  if (!analyser || !playing) { out.fill(0); return out; }
  const bins = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(bins);
  for (let i = 0; i < out.length; i += 1) out[i] = bins[Math.min(bins.length - 1, i + 1)] / 255;
  return out;
}

function newPiece(): Piece {
  pieceCount += 1;
  return planPiece(hashSeed(sessionSeed, pieceCount), settings.preset);
}

function currentIntensity(): number {
  const target = clampIntensity(tracker.intensityAt(Date.now()) + MUSIC_PRESETS[settings.preset].offset);
  return target;
}

function tick() {
  const c = ac;
  if (!c || !graph || !playing) return;
  const now = c.currentTime;
  if (nextBarAt < now) nextBarAt = now + 0.05;
  while (nextBarAt < now + LOOKAHEAD_S) {
    // Граница пьесы: после полного цикла прогрессии или сразу после смены пресета.
    const boundary = !piece || bar >= piece.bars || pendingPiece;
    if (boundary) {
      piece = newPiece();
      bar = 0;
      pendingPiece = false;
      emit();
    }
    const cur = piece as Piece;
    const barSec = (4 * 60) / cur.bpm;
    // Накал сглаживается на каждом такте: переход плавный, без скачков.
    smoothIntensity += (currentIntensity() - smoothIntensity) * (1 - Math.exp(-barSec / INTENSITY_TAU_S));
    scheduleBar(graph, cur, bar, smoothIntensity, nextBarAt);
    nextBarAt += barSec;
    bar += 1;
  }
}

function startScheduler() {
  const c = ensureContext();
  if (!c || !master) return;
  if (!piece) { piece = newPiece(); bar = 0; }
  nextBarAt = c.currentTime + 0.15;
  master.gain.cancelScheduledValues(c.currentTime);
  master.gain.setValueAtTime(0.0001, c.currentTime);
  master.gain.exponentialRampToValueAtTime(Math.max(0.0002, masterLevel()), c.currentTime + FADE_IN_S);
  if (timer === null) timer = window.setInterval(tick, TICK_MS);
  tick();
  emit();
}

function stopScheduler() {
  if (timer !== null) { window.clearInterval(timer); timer = null; }
  if (ac && master) {
    master.gain.cancelScheduledValues(ac.currentTime);
    master.gain.setValueAtTime(master.gain.value, ac.currentTime);
    master.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.4);
  }
}

function setPlaying(next: boolean) {
  if (playing === next) return;
  playing = next;
  if (next) startScheduler(); else stopScheduler();
  emit();
}

// --- управление ----------------------------------------------------------------

/** Пользовательское включение/выключение (кнопка). */
export function setMusicOn(on: boolean) {
  settings = { ...settings, on };
  persist();
  if (on && started) setPlaying(true);
  if (!on) setPlaying(false);
  emit();
}

/** Пресет — это настроение: спокойная или рабочая. Новая пьеса начнётся на ближайшей границе такта. */
export function setMusicPreset(preset: MusicPresetId) {
  settings = { ...settings, preset };
  persist();
  pendingPiece = true;
  emit();
}

/** Активность пользователя (сигнал для накала). Вызывается из интерфейса, без ИИ. */
export function musicPulse(kind: ActivityKind) {
  tracker.pulse(kind, Date.now());
}

/** Однократная подписка на первый жест и активность. Вызывается из App. */
export function initMusic() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  let lastMove = 0;
  const onGesture = (kind: ActivityKind) => () => {
    const now = Date.now();
    if (!started) {
      // Первое взаимодействие: запускаем спокойную музыку (если включена).
      started = true;
      if (settings.on) setPlaying(true);
    }
    if (kind === 'move') {
      if (now - lastMove < 200) return;
      lastMove = now;
    }
    tracker.pulse(kind, now);
  };
  window.addEventListener('pointerdown', onGesture('press'), { passive: true });
  window.addEventListener('keydown', onGesture('key'), { passive: true });
  window.addEventListener('pointermove', onGesture('move'), { passive: true });
  window.addEventListener('wheel', onGesture('wheel'), { passive: true });
  emit();
}
