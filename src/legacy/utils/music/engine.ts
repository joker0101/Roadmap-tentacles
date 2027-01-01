'use client';

/**
 * 8.2.6 §7 · Движок музыки: WebAudio без аудиофайлов. Отдельный канал от sound.ts (свой AudioContext и свой мастер).
 * 9.0: десять бесконечных треков (composer.ts). Активный трек выбирается по накалу активности и пресету
 * (спокойная / рабочая / бодрая сдвигают выбор). При смене трек сводится кроссфейдом на границе такта.
 * AudioContext создаётся лениво — только после первого жеста пользователя. Настройки сохраняются в localStorage.
 */
import { MUSIC_PRESETS, type MusicPresetId, MUSIC_PRESET_ORDER, MUSIC_TRACKS, type MusicTrack, barSeconds, composeBar, hashSeed, pickTrack } from './composer';
import { type MusicGraph, buildGraph, scheduleEvents } from './synth';
import { MusicDirector, type ActivityKind } from './director';

export interface MusicSettings { on: boolean; preset: MusicPresetId; volume: number }
export interface MusicState extends MusicSettings { playing: boolean; /** Название трека, который звучит сейчас. */ track: string }

const KEY = 'tentacles-music-v1';
const DEFAULTS: MusicSettings = { on: true, preset: 'calm', volume: 0.5 };
const LOOKAHEAD_S = 0.14;
const TICK_MS = 40;
/** Трек не меняется чаще, чем через столько тактов (без мерцания между соседними треками). */
const MIN_BARS_PER_TRACK = 8;
/** Длина кроссфейда между треками, с. */
const FADE_S = 3;
/** Сколько ждать затухания хвоста (реверб) до отключения канала, с. */
const TAIL_S = 4;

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
let snapshot: MusicState = { ...settings, playing, track: '' };

function emit() {
  snapshot = { ...settings, playing, track: current?.track.name ?? '' };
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

/** Канал: один трек, его граф, свой фейдер и своё положение на сетке тактов. */
interface Channel {
  track: MusicTrack;
  graph: MusicGraph;
  fader: GainNode;
  seed: number;
  bar: number;
  nextBarAt: number;
}

let ac: AudioContext | null = null;
let master: GainNode | null = null;
let analyser: AnalyserNode | null = null;
let timer: number | null = null;
let current: Channel | null = null;
/** Затухающие каналы: доигрывают хвост после кроссфейда, потом отключаются. */
const fading = new Set<{ ch: Channel; until: number }>();
let sessionSeed = hashSeed('tentacles', Math.floor(Math.random() * 1e9));
let trackStarts = 0;

const masterLevel = () => Math.min(1, settings.volume * 1.2); // после лимитера каналов: не выше 1, иначе клип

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

function createChannel(track: MusicTrack, at: number, fadeIn: boolean): Channel | null {
  const c = ac;
  if (!c || !master) return null;
  const graph = buildGraph(c, track, 1);
  const fader = c.createGain();
  fader.gain.setValueAtTime(fadeIn ? 0 : 1, at);
  if (fadeIn) fader.gain.linearRampToValueAtTime(1, at + FADE_S);
  graph.out.connect(fader).connect(master);
  trackStarts += 1;
  return { track, graph, fader, seed: hashSeed(sessionSeed, track.key, trackStarts), bar: 0, nextBarAt: at };
}

function scheduleBar(ch: Channel) {
  const intensity = director.intensityAt(Date.now());
  const events = composeBar(ch.track, ch.seed, ch.bar, intensity);
  scheduleEvents(ch.graph, events, ch.track.bpm, ch.nextBarAt);
  ch.nextBarAt += barSeconds(ch.track.bpm);
  ch.bar += 1;
}

/** Смена трека на границе такта: новый нарастает, старый затухает за FADE_S. */
function maybeSwitch(now: number) {
  const c = ac;
  if (!c || !current) return;
  if (current.bar < MIN_BARS_PER_TRACK) return;
  const want = pickTrack(director.intensityAt(Date.now()), settings.preset);
  if (want.key === current.track.key) return;
  const at = Math.max(now, current.nextBarAt);
  const next = createChannel(want, at, true);
  if (!next) return;
  current.fader.gain.setValueAtTime(1, at);
  current.fader.gain.linearRampToValueAtTime(0, at + FADE_S);
  fading.add({ ch: current, until: at + FADE_S + TAIL_S });
  current = next;
  emit();
}

function disposeChannel(ch: Channel) {
  try { ch.fader.disconnect(); ch.graph.out.disconnect(); } catch { /* уже отключён */ }
}

function tick() {
  const c = ac;
  if (!c || !playing || !current) return;
  const now = c.currentTime;
  maybeSwitch(now);
  const ch = current;
  if (ch.nextBarAt < now) ch.nextBarAt = now + 0.05;
  while (ch.nextBarAt < now + LOOKAHEAD_S) scheduleBar(ch);
  for (const f of [...fading]) {
    if (now >= f.until) { disposeChannel(f.ch); fading.delete(f); }
  }
}

function startScheduler() {
  const c = ensureContext();
  if (!c || !master) return;
  if (!current) current = createChannel(pickTrack(director.intensityAt(Date.now()), settings.preset), c.currentTime + 0.1, false);
  master.gain.cancelScheduledValues(c.currentTime);
  master.gain.setValueAtTime(0.0001, c.currentTime);
  master.gain.exponentialRampToValueAtTime(Math.max(0.0002, masterLevel()), c.currentTime + 1.5);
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
  if (on && director.active) setPlaying(true);
  if (!on) setPlaying(false);
  emit();
}

/** Пресет — это настроение: спокойная, рабочая или бодрая. Трек поменяется на ближайшей границе такта. */
export function setMusicPreset(preset: MusicPresetId) {
  settings = { ...settings, preset };
  persist();
  emit();
}

export function setMusicVolume(volume: number) {
  settings = { ...settings, volume: Math.min(1, Math.max(0, volume)) };
  persist();
  if (master && ac && playing) master.gain.setTargetAtTime(masterLevel(), ac.currentTime, 0.1);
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
export const __test = { loadSettings, director, tracks: MUSIC_TRACKS };
