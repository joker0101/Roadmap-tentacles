'use client';

/**
 * Процедурный звуковой движок (WebAudio, без внешних файлов).
 * Все действия имеют выразительный отклик; переключатель беззвучного режима сохраняется.
 */
export type SoundName =
  | 'add' | 'sibling' | 'delete' | 'edit' | 'status' | 'collapse' | 'expand'
  | 'drop' | 'link' | 'unlink' | 'copy' | 'join' | 'leave' | 'save' | 'error'
  | 'open' | 'toggle' | 'fullscreen' | 'chat' | 'preset' | 'undo' | 'redo'
  // 8.2.7 §2: новые дискретные действия.
  | 'grab' | 'magnet' | 'icon' | 'sticker' | 'thanks';

const KEY = 'tentacles-sound-muted';
let ctx: AudioContext | null = null;
let master: DynamicsCompressorNode | null = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* private mode */ }

export function isSoundMuted() { return muted; }
export function setSoundMuted(value: boolean) {
  muted = value;
  try { localStorage.setItem(KEY, value ? '1' : '0'); } catch { /* ignore */ }
  if (!value) void ensureContext();
}

function ensureContext(): { ac: AudioContext; out: AudioNode } | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createDynamicsCompressor();
    master.threshold.value = -12;
    master.knee.value = 18;
    master.ratio.value = 4;
    master.attack.value = 0.003;
    master.release.value = 0.16;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return { ac: ctx, out: master ?? ctx.destination };
}

interface Tone { f: number; t: number; d: number; type?: OscillatorType; g?: number; slide?: number }
const CUES: Record<SoundName, Tone[]> = {
  add:        [{ f: 520, t: 0, d: .10, type: 'sine', g: .38 }, { f: 780, t: .06, d: .14, type: 'sine', g: .34 }],
  sibling:    [{ f: 440, t: 0, d: .09, type: 'triangle', g: .34 }, { f: 587, t: .05, d: .12, type: 'triangle', g: .30 }],
  delete:     [{ f: 320, t: 0, d: .13, type: 'sine', g: .42, slide: 120 }, { f: 155, t: .06, d: .15, type: 'sine', g: .30 }],
  edit:       [{ f: 660, t: 0, d: .06, type: 'triangle', g: .22 }],
  status:     [{ f: 587, t: 0, d: .08, type: 'sine', g: .34 }, { f: 880, t: .06, d: .12, type: 'sine', g: .30 }],
  collapse:   [{ f: 720, t: 0, d: .17, type: 'sine', g: .34, slide: 260 }],
  expand:     [{ f: 290, t: 0, d: .17, type: 'sine', g: .34, slide: 740 }],
  drop:       [{ f: 250, t: 0, d: .07, type: 'sine', g: .38 }, { f: 380, t: .04, d: .09, type: 'sine', g: .28 }],
  link:       [{ f: 523, t: 0, d: .07, type: 'triangle', g: .32 }, { f: 659, t: .06, d: .07, type: 'triangle', g: .32 }, { f: 784, t: .12, d: .12, type: 'triangle', g: .30 }],
  unlink:     [{ f: 659, t: 0, d: .07, type: 'triangle', g: .30 }, { f: 440, t: .06, d: .12, type: 'triangle', g: .26 }],
  copy:       [{ f: 988, t: 0, d: .06, type: 'sine', g: .30 }, { f: 1319, t: .05, d: .11, type: 'sine', g: .26 }],
  join:       [{ f: 523, t: 0, d: .10, type: 'sine', g: .36 }, { f: 659, t: .08, d: .10, type: 'sine', g: .36 }, { f: 784, t: .16, d: .16, type: 'sine', g: .34 }],
  leave:      [{ f: 659, t: 0, d: .10, type: 'sine', g: .30 }, { f: 494, t: .08, d: .15, type: 'sine', g: .26 }],
  save:       [{ f: 880, t: 0, d: .06, type: 'sine', g: .24 }],
  error:      [{ f: 220, t: 0, d: .13, type: 'sawtooth', g: .22 }, { f: 175, t: .10, d: .16, type: 'sawtooth', g: .20 }],
  open:       [{ f: 392, t: 0, d: .09, type: 'sine', g: .30 }, { f: 523, t: .06, d: .13, type: 'sine', g: .28 }],
  toggle:     [{ f: 540, t: 0, d: .06, type: 'triangle', g: .22 }],
  fullscreen: [{ f: 440, t: 0, d: .10, type: 'sine', g: .30, slide: 680 }],
  chat:       [{ f: 659, t: 0, d: .08, type: 'sine', g: .34 }, { f: 988, t: .07, d: .13, type: 'sine', g: .30 }],
  preset:     [{ f: 440, t: 0, d: .08, type: 'sine', g: .32 }, { f: 554, t: .06, d: .09, type: 'sine', g: .32 }, { f: 659, t: .12, d: .14, type: 'sine', g: .30 }],
  // 8.2.5: «назад» — нисходящий сигнал, «вперёд» — восходящий.
  undo:       [{ f: 620, t: 0, d: .12, type: 'triangle', g: .30, slide: 380 }],
  redo:       [{ f: 380, t: 0, d: .12, type: 'triangle', g: .30, slide: 620 }],
  // 8.2.7 §2: тихие, короче остальных.
  grab:       [{ f: 330, t: 0, d: .05, type: 'sine', g: .16 }],
  magnet:     [{ f: 698, t: 0, d: .06, type: 'sine', g: .14 }],
  icon:       [{ f: 494, t: 0, d: .07, type: 'triangle', g: .22 }, { f: 622, t: .05, d: .08, type: 'triangle', g: .20 }],
  sticker:    [{ f: 466, t: 0, d: .10, type: 'sine', g: .24 }, { f: 622, t: .07, d: .12, type: 'sine', g: .22 }],
  thanks:     [{ f: 587, t: 0, d: .12, type: 'sine', g: .22 }, { f: 880, t: .10, d: .16, type: 'sine', g: .20 }],
};

/** Тестовый журнал (только если страница его завела): имена сыгранных сигналов. Без мьюта — не пишется. */
function logForTests(name: SoundName) {
  const log = (globalThis as { __tentaclesSounds?: SoundName[] }).__tentaclesSounds;
  if (log) log.push(name);
}

export function playSound(name: SoundName) {
  if (muted) return;
  logForTests(name);
  const target = ensureContext();
  if (!target) return;
  const { ac, out } = target;
  const fire = () => {
    const now = ac.currentTime;
    for (const tone of CUES[name]) {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = tone.type ?? 'sine';
      const start = now + tone.t;
      osc.frequency.setValueAtTime(tone.f, start);
      if (tone.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, tone.slide), start + tone.d);
      const g = tone.g ?? .28;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(g, start + .012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.d);
      osc.connect(gain).connect(out);
      osc.start(start);
      osc.stop(start + tone.d + .02);
    }
  };
  if (ac.state === 'running') fire();
  else void ac.resume().then(fire).catch(() => {});
}
