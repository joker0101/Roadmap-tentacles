// Вход для офлайн-рендера музыки в браузере (собирается esbuild в tests/music-render.mjs). Не часть приложения.
import { type MusicMood, hashSeed, planPiece } from '../src/legacy/utils/music/theory';
import { buildMusicGraph, scheduleBar } from '../src/legacy/utils/music/synth';
import { spectrum } from './music-spectrum';

export interface Stats {
  seconds: number; peak: number; rmsDb: number; clipped: number; lowDb: number; highDb: number; midDb: number;
  centroidHz: number; aboveFrac3k: number; aboveFrac6k: number; bpm: number;
}

async function renderMood(mood: MusicMood, bars: number, intensity: number, seedNum: number): Promise<Stats> {
  const sr = 44100;
  const piece = planPiece(hashSeed('render', seedNum), mood);
  const bar = (4 * 60) / piece.bpm;
  const seconds = bars * bar + 4; // хвост реверберации и пэдов
  const ac = new OfflineAudioContext(2, Math.ceil(seconds * sr), sr);
  const g = buildMusicGraph(ac, ac.destination); // пик измеряется после лимитера, мастер-громкость не нужна
  for (let b = 0; b < bars; b += 1) scheduleBar(g, piece, b, intensity, b * bar);
  const buf = await ac.startRendering();
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  // Полосы: одно-полюсные фильтры (низ < 180 Гц, верх > 5 кГц; середина — остальное).
  const a = (fc: number) => 1 - Math.exp((-2 * Math.PI * fc) / sr);
  const aLo = a(180), aHi = a(5000);
  let lo = 0, hi = 0, mid = 0, lpLo = 0, lpHi = 0, sq = 0, peak = 0, clipped = 0;
  const mono = new Float32Array(L.length);
  for (let i = 0; i < L.length; i += 1) {
    const x = (L[i] + R[i]) / 2;
    mono[i] = x;
    lpLo += aLo * (x - lpLo);
    lpHi += aHi * (x - lpHi);
    const low = lpLo, high = x - lpHi, midBand = lpHi - lpLo;
    lo += low * low; hi += high * high; mid += midBand * midBand;
    sq += x * x;
    const ax = Math.abs(x);
    if (ax > peak) peak = ax;
    if (ax >= 0.999) clipped += 1;
  }
  const db = (v: number) => 10 * Math.log10(Math.max(1e-12, v / L.length));
  const sp = spectrum(mono, sr);
  return { seconds, peak, rmsDb: db(sq), clipped, lowDb: db(lo), highDb: db(hi), midDb: db(mid), bpm: piece.bpm, ...sp };
}

(window as unknown as { renderMusic: (mood: MusicMood, bars: number, intensity: number, seed: number) => Promise<Stats> }).renderMusic =
  (mood, bars, intensity, seedNum) => renderMood(mood, bars, intensity, seedNum);
