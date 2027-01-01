'use client';
/**
 * 9.0 · Звук: WebAudio без файлов. Тёплые пэды (два треугольных осциллятора с расстройкой ±5 центов,
 * октавный синус, медленная атака, общий низкий фильтр), мягкое пианино (аддитивный синус с затуханием
 * и срезом), редкий суб-бас, тихий «воздух» (низкочастотный шум) и реверберация (свёртка с шумовым
 * импульсом). Ударных, арпеджио и пилы нет. Цепочка: сумма → компрессор → лимитер (пик ниже 0.9).
 */
import { type BarPlan, type NoteEvent, type Piece, midiToHz, planBar } from './theory';

export interface MusicGraph {
  ac: BaseAudioContext;
  /** Общая шина для слоёв: сюда подключается реверберация и лимитер. */
  chainIn: GainNode;
  padBus: GainNode;
  padFilter: BiquadFilterNode;
  pianoBus: GainNode;
  airGain: GainNode;
}

const PAD_NOTE_LEVEL = 0.2;
const PAD_ATTACK_S = 3.2;
const PAD_RELEASE_S = 3;

/** Импульс реверберации: шум с экспоненциальным спадом, 3.2 с, без внешних файлов. */
function makeImpulse(ac: BaseAudioContext): AudioBuffer {
  const len = Math.floor(ac.sampleRate * 3.2);
  const buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const d = buf.getChannelData(ch);
    let a = 12345 + ch * 977;
    for (let i = 0; i < len; i += 1) {
      a = (a * 1664525 + 1013904223) >>> 0;
      const noise = a / 4294967296 * 2 - 1;
      d[i] = noise * Math.exp((-3.5 * i) / len);
    }
  }
  return buf;
}

/** Построить граф музыки. dest — куда выводить (мастер-громкость или выход браузера). */
export function buildMusicGraph(ac: BaseAudioContext, dest: AudioNode): MusicGraph {
  const chainIn = ac.createGain();
  chainIn.gain.value = 1;

  // Сухой и влажный пути.
  const dry = ac.createGain();
  dry.gain.value = 0.8;
  const conv = ac.createConvolver();
  conv.buffer = makeImpulse(ac);
  const wet = ac.createGain();
  wet.gain.value = 0.4;
  chainIn.connect(dry);
  chainIn.connect(conv).connect(wet);

  // Компрессор мягко сводит слои; лимитер не даёт пику выйти за порог (около −2 дБ).
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 12;
  comp.ratio.value = 2.5;
  comp.attack.value = 0.03;
  comp.release.value = 0.3;
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -4;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.08;
  dry.connect(comp);
  wet.connect(comp);
  // Выходной трим −1.4 дБ после лимитера: линейно сдвигает и RMS, и пик. Без него самый громкий случай
  // (спокойная, высокий накал) давал −11.6 дБ RMS; компрессор съедал почти всю разницу от уровня пэдов.
  const trim = ac.createGain();
  trim.gain.value = 0.85;
  comp.connect(limiter).connect(trim).connect(dest);

  const padBus = ac.createGain();
  padBus.gain.value = 0.2;
  const padFilter = ac.createBiquadFilter();
  padFilter.type = 'lowpass';
  padFilter.frequency.value = 650;
  padFilter.Q.value = 0.4;
  padBus.connect(padFilter).connect(chainIn);

  const pianoBus = ac.createGain();
  pianoBus.gain.value = 1;
  const pianoFilter = ac.createBiquadFilter();
  pianoFilter.type = 'lowpass';
  pianoFilter.frequency.value = 2600;
  pianoFilter.Q.value = 0.3;
  pianoBus.connect(pianoFilter).connect(chainIn);

  // Воздух: белый шум, отфильтрованный до 280 Гц, зацикленный.
  const noiseLen = Math.floor(ac.sampleRate * 2);
  const noise = ac.createBuffer(1, noiseLen, ac.sampleRate);
  const nd = noise.getChannelData(0);
  let a = 777;
  for (let i = 0; i < noiseLen; i += 1) { a = (a * 1664525 + 1013904223) >>> 0; nd[i] = a / 4294967296 * 2 - 1; }
  const src = ac.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const airLp = ac.createBiquadFilter();
  airLp.type = 'lowpass';
  airLp.frequency.value = 280;
  const airGain = ac.createGain();
  airGain.gain.value = 0.012;
  src.connect(airLp).connect(airGain).connect(chainIn);
  src.start();

  return { ac, chainIn, padBus, padFilter, pianoBus, airGain };
}

function playPad(g: MusicGraph, ev: NoteEvent, t: number, dur: number) {
  const { ac } = g;
  const f = midiToHz(ev.midi);
  const end = t + dur;
  const env = ac.createGain();
  env.gain.setValueAtTime(0, t);
  env.gain.setTargetAtTime(PAD_NOTE_LEVEL * ev.level, t, PAD_ATTACK_S / 3.5);
  env.gain.setTargetAtTime(0, end, PAD_RELEASE_S / 3.5);
  env.connect(g.padBus);
  const stopAt = end + PAD_RELEASE_S * 4;
  const oscs: OscillatorNode[] = [];
  for (const cents of [-5, 5]) {
    const o = ac.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    o.detune.value = cents;
    const g2 = ac.createGain();
    g2.gain.value = 0.5;
    o.connect(g2).connect(env);
    oscs.push(o);
  }
  // Октава ниже: тёплое основание, синус.
  const sub = ac.createOscillator();
  sub.type = 'sine';
  sub.frequency.value = f / 2;
  const subGain = ac.createGain();
  subGain.gain.value = 0.3;
  sub.connect(subGain).connect(env);
  oscs.push(sub);
  for (const o of oscs) { o.start(t); o.stop(stopAt); }
  sub.onended = () => { env.disconnect(); subGain.disconnect(); };
}

/** Мягкое пианино: синусы гармоник с разным затуханием (верхние гаснут быстрее). */
function playPiano(g: MusicGraph, ev: NoteEvent, t: number) {
  const { ac } = g;
  const f = midiToHz(ev.midi);
  const out = ac.createGain();
  out.gain.value = ev.level;
  out.connect(g.pianoBus);
  const partials: Array<[number, number, number]> = [[1, 1, 2.6], [2, 0.3, 1.4], [3, 0.1, 0.8], [4, 0.04, 0.5]];
  const parts: Array<{ o: OscillatorNode; e: GainNode }> = [];
  for (const [ratio, amp, tau] of partials) {
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.value = f * ratio;
    const e = ac.createGain();
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(amp, t + 0.012);
    e.gain.setTargetAtTime(0, t + 0.012, tau);
    o.connect(e).connect(out);
    o.start(t);
    o.stop(t + 0.012 + tau * 6);
    parts.push({ o, e });
  }
  // Первая гармоника звучит дольше всех: по её окончании узлы отключаются (без таймеров — офлайн-рендер тоже верен).
  parts[0].o.onended = () => { for (const p of parts) p.e.disconnect(); out.disconnect(); };
}

function playSub(g: MusicGraph, ev: NoteEvent, t: number, dur: number) {
  const { ac } = g;
  const o = ac.createOscillator();
  o.type = 'sine';
  o.frequency.value = midiToHz(ev.midi);
  const env = ac.createGain();
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(0.16 * ev.level, t + 1.5);
  env.gain.setTargetAtTime(0, t + dur, 0.9);
  o.connect(env).connect(g.chainIn);
  o.start(t);
  o.stop(t + dur + 4);
  o.onended = () => env.disconnect();
}

/** Запланировать один такт. t0 — абсолютное время начала такта (сек. контекста). */
export function scheduleBar(g: MusicGraph, piece: Piece, bar: number, intensity: number, t0: number): BarPlan {
  const plan = planBar(piece, bar, intensity);
  const beat = 60 / piece.bpm;
  // Параметры меняются плавно: постоянные времени 1–2 с, без скачков между тактами.
  g.padBus.gain.setTargetAtTime(plan.padLevel, t0, 1.2);
  g.padFilter.frequency.setTargetAtTime(plan.cutoffHz, t0, 1.5);
  g.airGain.gain.setTargetAtTime(plan.airLevel, t0, 2);
  for (const ev of plan.events) {
    const t = t0 + ev.beat * beat;
    if (ev.kind === 'pad') playPad(g, ev, t, ev.beats * beat);
    else if (ev.kind === 'piano') playPiano(g, ev, t);
    else playSub(g, ev, t, ev.beats * beat);
  }
  return plan;
}
