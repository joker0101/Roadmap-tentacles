'use client';

/**
 * 8.2.6 §7 · Движок музыки: WebAudio без аудиофайлов. Отдельный канал от sound.ts (свой AudioContext и свой мастер).
 * AudioContext создаётся лениво — только после первого жеста пользователя. Настройки сохраняются в localStorage.
 */
import { MUSIC_PRESETS, type MusicEvent, type MusicPresetId, barSeconds, composeBar, hashSeed, MUSIC_PRESET_ORDER } from './composer';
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
let master: GainNode | null = null;
let analyser: AnalyserNode | null = null;
let noise: AudioBuffer | null = null;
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
    master = ac.createGain();
    analyser = ac.createAnalyser();
    analyser.fftSize = 64;
    analyser.smoothingTimeConstant = 0.7;
    master.connect(analyser).connect(ac.destination);
    noise = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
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

function tone(c: AudioContext, dest: AudioNode, when: number, ev: MusicEvent, bpm: number) {
  const dur = ev.dur * (60 / bpm);
  const f = ev.midi ? 440 * Math.pow(2, (ev.midi - 69) / 12) : 0;
  const env = c.createGain();
  env.connect(dest);
  if (ev.kind === 'hat' || ev.kind === 'kick') {
    if (ev.kind === 'hat') {
      const src = c.createBufferSource();
      src.buffer = noise;
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7000;
      src.connect(hp).connect(env);
      env.gain.setValueAtTime(ev.gain, when);
      env.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
      src.start(when, Math.random() * 0.3);
      src.stop(when + 0.06);
    } else {
      const osc = c.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(120, when);
      osc.frequency.exponentialRampToValueAtTime(45, when + 0.15);
      osc.connect(env);
      env.gain.setValueAtTime(ev.gain, when);
      env.gain.exponentialRampToValueAtTime(0.0001, when + 0.3);
      osc.start(when);
      osc.stop(when + 0.32);
    }
    return;
  }
  const attack = ev.kind === 'pad' ? 0.6 : 0.02;
  const release = ev.kind === 'pad' ? Math.max(0.8, dur * 0.4) : Math.max(0.12, dur * 0.6);
  const oscs: OscillatorNode[] = [];
  const voices = ev.kind === 'pad' ? [-7, 7] : [0];
  for (const cents of voices) {
    const osc = c.createOscillator();
    osc.type = ev.kind === 'bass' ? 'triangle' : ev.kind === 'pad' ? 'sine' : 'triangle';
    osc.frequency.value = f;
    osc.detune.value = cents;
    osc.connect(env);
    oscs.push(osc);
  }
  if (ev.kind === 'pad') {
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    env.disconnect();
    env.connect(lp).connect(dest);
  }
  env.gain.setValueAtTime(0.0001, when);
  env.gain.exponentialRampToValueAtTime(ev.gain / voices.length, when + attack);
  env.gain.setValueAtTime(ev.gain / voices.length, when + Math.max(attack, dur));
  env.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(attack, dur) + release);
  for (const osc of oscs) {
    osc.start(when);
    osc.stop(when + Math.max(attack, dur) + release + 0.05);
  }
}

function scheduleBar(c: AudioContext) {
  const preset = MUSIC_PRESETS[settings.preset];
  const bpm = preset.bpm;
  const intensity = director.intensityAt(Date.now());
  const events = composeBar(preset, seed, bar, intensity);
  const beatS = 60 / bpm;
  for (const ev of events) tone(c, master!, nextBarAt + ev.beat * beatS, ev, bpm);
  nextBarAt += barSeconds(bpm);
  bar += 1;
}

function tick() {
  const c = ac;
  if (!c || !playing) return;
  if (nextBarAt < c.currentTime) nextBarAt = c.currentTime + 0.05;
  while (nextBarAt < c.currentTime + LOOKAHEAD_S) scheduleBar(c);
}

function startScheduler() {
  const c = ensureContext();
  if (!c || !master) return;
  if (timer !== null) return;
  master.gain.cancelScheduledValues(c.currentTime);
  master.gain.setValueAtTime(0.0001, c.currentTime);
  master.gain.exponentialRampToValueAtTime(Math.max(0.0002, settings.volume * 0.6), c.currentTime + 1.5);
  nextBarAt = c.currentTime + 0.1;
  timer = window.setInterval(tick, TICK_MS);
  tick();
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

export function setMusicPreset(preset: MusicPresetId) {
  settings = { ...settings, preset };
  persist();
  emit();
}

export function setMusicVolume(volume: number) {
  settings = { ...settings, volume: Math.min(1, Math.max(0, volume)) };
  persist();
  if (master && ac && playing) master.gain.setTargetAtTime(settings.volume * 0.6, ac.currentTime, 0.1);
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
