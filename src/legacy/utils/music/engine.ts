'use client';

/**
 * 8.2.6 §7 · Движок музыки: WebAudio без аудиофайлов. Отдельный канал от sound.ts (свой AudioContext и свой мастер).
 * AudioContext создаётся лениво — только после первого жеста пользователя. Настройки сохраняются в localStorage.
 */
import { MUSIC_PRESETS, type MusicPresetId, barSeconds, composeBar, hashSeed, MUSIC_PRESET_ORDER } from './composer';
import { type MusicGraph, applyPreset, buildGraph, scheduleEvents } from './synth';
import { MusicDirector, type ActivityKind } from './director';

export interface MusicSettings { on: boolean; preset: MusicPresetId; volume: number }
export interface MusicState extends MusicSettings { playing: boolean }

const KEY = 'tentacles-music-v1';
const DEFAULTS: MusicSettings = { on: true, preset: 'calm', volume: 0.5 };
const LOOKAHEAD_S = 0.14;
const TICK_MS = 40;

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
const director = new MusicDirector();
const listeners = new Set<() => void>();
let snapshot: MusicState = { ...settings, playing };

function emit() {
  snapshot = { ...settings, playing };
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

// --- WebAudio -----------------------------------------------------------------
let ac: AudioContext | null = null;
let graph: MusicGraph | null = null;
let analyser: AnalyserNode | null = null;
let timer: number | null = null;
let nextBarAt = 0;
let bar = 0;
const seed = hashSeed('tentacles', Math.floor(Math.random() * 1e9));

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ac) {
    ac = new AC();
    graph = buildGraph(ac, MUSIC_PRESETS[settings.preset], settings.volume * 1.2);
    analyser = ac.createAnalyser();
    analyser.fftSize = 64;
    analyser.smoothingTimeConstant = 0.7;
    graph.out.connect(analyser).connect(ac.destination);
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

function scheduleBar(c: AudioContext) {
  if (!graph) return;
  const preset = MUSIC_PRESETS[settings.preset];
  const intensity = director.intensityAt(Date.now());
  const events = composeBar(preset, seed, bar, intensity);
  scheduleEvents(graph, events, preset.bpm, nextBarAt);
  nextBarAt += barSeconds(preset.bpm);
  bar += 1;
  void c;
}

function tick() {
  const c = ac;
  if (!c || !playing) return;
  if (nextBarAt < c.currentTime) nextBarAt = c.currentTime + 0.05;
  while (nextBarAt < c.currentTime + LOOKAHEAD_S) scheduleBar(c);
}

function startScheduler() {
  const c = ensureContext();
  if (!c || !graph) return;
  if (timer !== null) return;
  graph.trim.gain.cancelScheduledValues(c.currentTime);
  graph.trim.gain.setValueAtTime(0.0001, c.currentTime);
  graph.trim.gain.exponentialRampToValueAtTime(Math.max(0.0002, settings.volume * 1.2), c.currentTime + 1.5);
  nextBarAt = c.currentTime + 0.1;
  timer = window.setInterval(tick, TICK_MS);
  tick();
}

function stopScheduler() {
  if (timer !== null) { window.clearInterval(timer); timer = null; }
  if (ac && graph) {
    graph.trim.gain.cancelScheduledValues(ac.currentTime);
    graph.trim.gain.setValueAtTime(graph.trim.gain.value, ac.currentTime);
    graph.trim.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.4);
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
  if (on && director.active) setPlaying(true);
  if (!on) setPlaying(false);
  emit();
}

export function setMusicPreset(preset: MusicPresetId) {
  settings = { ...settings, preset };
  persist();
  if (graph && ac) applyPreset(graph, MUSIC_PRESETS[preset], ac.currentTime);
  emit();
}

export function setMusicVolume(volume: number) {
  settings = { ...settings, volume: Math.min(1, Math.max(0, volume)) };
  persist();
  if (graph && ac && playing) graph.trim.gain.setTargetAtTime(settings.volume * 1.2, ac.currentTime, 0.1);
  emit();
}

export function nextMusicPreset(): MusicPresetId {
  const i = MUSIC_PRESET_ORDER.indexOf(settings.preset);
  const next = MUSIC_PRESET_ORDER[(i + 1) % MUSIC_PRESET_ORDER.length];
  setMusicPreset(next);
  return next;
}

/** Активность пользователя (сигнал для режиссёра). Вызывается из интерфейса, без ИИ. */
export function musicPulse(kind: ActivityKind) {
  director.pulse(kind, Date.now());
}

/** Накал, который сейчас слышен (для тестов и отладки). */
export function musicIntensity(): number {
  return director.intensityAt(Date.now());
}

let initialized = false;
/** Однократная подписка на первый жест и активность. Вызывается из App. */
export function initMusic() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  let lastMove = 0;
  const onGesture = (kind: ActivityKind) => () => {
    const now = Date.now();
    if (!director.active) {
      // Первое взаимодействие: запускаем спокойную музыку (если включена).
      director.markStarted(now);
      if (settings.on) setPlaying(true);
    }
    if (kind === 'move') {
      if (now - lastMove < 200) return;
      lastMove = now;
    }
    director.pulse(kind, now);
  };
  window.addEventListener('pointerdown', onGesture('press'), { passive: true });
  window.addEventListener('keydown', onGesture('key'), { passive: true });
  window.addEventListener('pointermove', onGesture('move'), { passive: true });
  window.addEventListener('wheel', onGesture('wheel'), { passive: true });
  emit();
}

/** Для тестов: состояние без DOM. */
export const __test = { loadSettings, director, composeBar };
