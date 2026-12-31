/**
 * 8.2.6 §7 · Синтезатор Tentacles Pulse (WebAudio, без файлов). Работает и в реальном AudioContext,
 * и в OfflineAudioContext — поэтому звучание проверяется офлайн-рендером (tests/music-render.mjs).
 */
import type { MusicEvent, MusicPreset } from './composer';

type Ctx = BaseAudioContext;

export interface MusicGraph {
  ac: Ctx;
  /** Вход для всех голосов. */
  bus: GainNode;
  /** Выход на динамики. */
  out: GainNode;
  /** Общий уровень (меняет громкость без клипов). */
  trim: GainNode;
  reverbSend: GainNode;
  delaySend: GainNode;
  delay: DelayNode;
  reverbWet: GainNode;
  delayWet: GainNode;
  noise: AudioBuffer;
}

/** Пресет меняет только глубину ревербератора и дилэя (звучание голосов остаётся). */
export function applyPreset(g: MusicGraph, preset: MusicPreset, at: number) {
  g.reverbWet.gain.setTargetAtTime(preset.reverb, at, 0.2);
  g.delayWet.gain.setTargetAtTime(preset.delay, at, 0.2);
}

/** Импульсный отклик «зала»: шумовой хвост с экспоненциальным спадом, стерео. */
function impulse(ac: Ctx, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(ac.sampleRate * seconds);
  const buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

/** Общая цепочка: голоса → сухой тракт и посылы → компрессор (плотность) → лимитер-компрессор → выход. */
export function buildGraph(ac: Ctx, preset: MusicPreset, volume: number): MusicGraph {
  // Цепочка: голоса → склейка → уровень (volume) → лимитер → выход. Лимитер стоит после уровня, иначе пики клипуют.
  const out = ac.createGain();
  out.gain.value = 1;
  const trim = ac.createGain();
  trim.gain.value = volume;
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 4;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  const glue = ac.createDynamicsCompressor();
  glue.threshold.value = -24;
  glue.knee.value = 8;
  glue.ratio.value = 2.2;
  glue.attack.value = 0.01;
  glue.release.value = 0.2;
  glue.connect(trim).connect(limiter).connect(out);

  const bus = ac.createGain();
  bus.connect(glue);

  const reverb = ac.createConvolver();
  reverb.buffer = impulse(ac, 2.6, 2.6);
  const reverbWet = ac.createGain();
  reverbWet.gain.value = preset.reverb;
  const reverbSend = ac.createGain();
  reverbSend.connect(reverb).connect(reverbWet).connect(glue);

  const delay = ac.createDelay(2);
  delay.delayTime.value = 0.36;
  const feedback = ac.createGain();
  feedback.gain.value = 0.34;
  const damp = ac.createBiquadFilter();
  damp.type = 'lowpass';
  damp.frequency.value = 2600;
  const delayWet = ac.createGain();
  delayWet.gain.value = preset.delay;
  const delaySend = ac.createGain();
  delaySend.connect(delay);
  delay.connect(damp).connect(feedback).connect(delay);
  damp.connect(delayWet).connect(glue);

  const noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i += 1) nd[i] = Math.random() * 2 - 1;
  return { ac, bus, out, trim, reverbSend, delaySend, delay, reverbWet, delayWet, noise };
}

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

function kick(g: MusicGraph, t: number, gain: number) {
  const { ac, bus } = g;
  const osc = ac.createOscillator();
  const env = ac.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(150, t);
  osc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  env.gain.setValueAtTime(gain, t);
  env.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
  osc.connect(env).connect(bus);
  osc.start(t);
  osc.stop(t + 0.45);
  // щелчок атаки
  const click = ac.createBufferSource();
  click.buffer = g.noise;
  const hp = ac.createBiquadFilter();
  hp.type = 'bandpass';
  hp.frequency.value = 3200;
  const ce = ac.createGain();
  ce.gain.setValueAtTime(gain * 0.25, t);
  ce.gain.exponentialRampToValueAtTime(0.001, t + 0.012);
  click.connect(hp).connect(ce).connect(bus);
  click.start(t, Math.random() * 0.5);
  click.stop(t + 0.02);
}

function snare(g: MusicGraph, t: number, gain: number) {
  const { ac, bus } = g;
  const src = ac.createBufferSource();
  src.buffer = g.noise;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1900;
  bp.Q.value = 0.9;
  const env = ac.createGain();
  env.gain.setValueAtTime(gain, t);
  env.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
  src.connect(bp).connect(env).connect(bus);
  src.start(t, Math.random() * 0.4);
  src.stop(t + 0.25);
  const tone = ac.createOscillator();
  const te = ac.createGain();
  tone.type = 'triangle';
  tone.frequency.setValueAtTime(190, t);
  tone.frequency.exponentialRampToValueAtTime(120, t + 0.1);
  te.gain.setValueAtTime(gain * 0.6, t);
  te.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
  tone.connect(te).connect(bus);
  tone.start(t);
  tone.stop(t + 0.18);
}

function hat(g: MusicGraph, t: number, gain: number, dur: number) {
  const { ac, bus } = g;
  const src = ac.createBufferSource();
  src.buffer = g.noise;
  const hp = ac.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 7800;
  const env = ac.createGain();
  env.gain.setValueAtTime(gain, t);
  env.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(hp).connect(env).connect(bus);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

/** Пильообразный голос с фильтром: кривая фильтра задаёт «щелчок» атаки. */
function saw(
  g: MusicGraph,
  t: number,
  dur: number,
  midi: number,
  gain: number,
  opts: { cutoff: number; env: number; attack: number; release: number; detune: number[]; send: 'delay' | 'reverb' | 'both' | 'none'; wave?: OscillatorType },
) {
  const { ac } = g;
  const f = hz(midi);
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 3;
  // Фильтр открывается в атаке (cutoff + env) и спадает к cutoff·0.35: «щелчок» звука.
  filter.frequency.setValueAtTime(opts.cutoff + opts.env, t);
  filter.frequency.exponentialRampToValueAtTime(Math.max(60, opts.cutoff * 0.35), t + Math.max(0.08, dur));
  const amp = ac.createGain();
  const end = t + dur;
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + opts.attack);
  amp.gain.setValueAtTime(gain, end);
  amp.gain.exponentialRampToValueAtTime(0.0001, end + opts.release);
  filter.connect(amp);
  if (opts.send === 'both' || opts.send === 'reverb') amp.connect(g.reverbSend);
  if (opts.send === 'both' || opts.send === 'delay') amp.connect(g.delaySend);
  amp.connect(g.bus);
  for (const cents of opts.detune) {
    const osc = ac.createOscillator();
    osc.type = opts.wave ?? 'sawtooth';
    osc.frequency.value = f;
    osc.detune.value = cents;
    osc.connect(filter);
    osc.start(t);
    osc.stop(end + opts.release + 0.05);
  }
}

/** Выполнить события такта, начиная с `start` (секунды шкалы контекста). */
export function scheduleEvents(g: MusicGraph, events: MusicEvent[], bpm: number, start: number, delayBeat = 0.75) {
  const beat = 60 / bpm;
  g.delay.delayTime.setValueAtTime(Math.min(1.9, delayBeat * beat), start);
  for (const ev of events) {
    const t = start + ev.beat * beat;
    const dur = Math.max(0.05, ev.dur * beat);
    switch (ev.kind) {
      case 'kick': kick(g, t, ev.gain); break;
      case 'snare': snare(g, t, ev.gain); break;
      case 'hat': hat(g, t, ev.gain, 0.06); break;
      case 'bass':
        saw(g, t, dur, ev.midi, ev.gain, { cutoff: 900, env: 1400, attack: 0.005, release: 0.06, detune: [0], send: 'none' });
        break;
      case 'pad':
        saw(g, t, dur, ev.midi, ev.gain, { cutoff: 1100, env: 500, attack: 0.5, release: 1.2, detune: [-9, 9], send: 'reverb' });
        break;
      case 'arp':
        saw(g, t, dur, ev.midi, ev.gain, { cutoff: 2600, env: 2200, attack: 0.004, release: 0.05, detune: [0], send: 'delay', wave: 'square' });
        break;
      case 'lead':
        saw(g, t, dur, ev.midi, ev.gain, { cutoff: 3400, env: 1800, attack: 0.012, release: 0.18, detune: [-7, 0, 7], send: 'both' });
        break;
    }
  }
}
