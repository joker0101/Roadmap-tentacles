// Вход для офлайн-рендера музыки в браузере (собирается esbuild в tests/music-render.mjs). Не часть приложения.
import { MUSIC_PRESETS, MUSIC_TRACKS, barSeconds, composeBar, hashSeed, type MusicPresetId, type TrackSound } from '../src/legacy/utils/music/composer';
import { applyPreset, buildGraph, scheduleEvents } from '../src/legacy/utils/music/synth';

interface Stats { seconds: number; peak: number; rmsDb: number; clipped: number; lowDb: number; highDb: number; midDb: number }

async function renderSound(preset: TrackSound, bars: number, intensity: number, seedNum: number): Promise<Stats> {
    const sr = 44100;
    const bar = barSeconds(preset.bpm);
    const seconds = bars * bar + 2.5; // хвост реверберации
    const ac = new OfflineAudioContext(2, Math.ceil(seconds * sr), sr);
    const g = buildGraph(ac, preset, 0.6);
    applyPreset(g, preset, 0);
    g.out.connect(ac.destination);
    const seed = hashSeed('render', seedNum);
    for (let b = 0; b < bars; b += 1) scheduleEvents(g, composeBar(preset, seed, b, intensity), preset.bpm, b * bar);
    const buf = await ac.startRendering();
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    // Полосы: одно-полюсные фильтры (низ < 180 Гц, верх > 5 кГц; середина — остальное).
    const a = (fc: number) => 1 - Math.exp((-2 * Math.PI * fc) / sr);
    const aLo = a(180), aHi = a(5000);
    let lo = 0, hi = 0, mid = 0, lpLo = 0, lpHi = 0, sq = 0, peak = 0, clipped = 0;
    for (let i = 0; i < L.length; i += 1) {
      const x = (L[i] + R[i]) / 2;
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
    return {
      seconds, peak, rmsDb: db(sq), clipped, lowDb: db(lo), highDb: db(hi), midDb: db(mid),
    };
}

(window as unknown as { renderMusic: (id: MusicPresetId, bars: number, intensity: number, seed: number) => Promise<Stats> }).renderMusic =
  (id, bars, intensity, seedNum) => renderSound(MUSIC_PRESETS[id], bars, intensity, seedNum);
(window as unknown as { renderTrack: (key: string, bars: number, intensity: number, seed: number) => Promise<Stats> }).renderTrack =
  (key, bars, intensity, seedNum) => {
    const t = MUSIC_TRACKS.find((x) => x.key === key);
    if (!t) throw new Error(`нет трека ${key}`);
    return renderSound(t, bars, intensity, seedNum);
  };
