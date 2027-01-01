'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { MUSIC_PRESETS, MUSIC_PRESET_ORDER, type MusicPresetId, presetCaption } from '../utils/music/theory';
import { getMusicState, musicLevels, setMusicOn, setMusicPreset, subscribeMusic } from '../utils/music/engine';

const BARS = 5;

/** Мини-эквалайзер: читает спектр движка по кадрам; без музыки — лёгкая статичная «пауза». */
function Equalizer({ color, active }: { color: string; active: boolean }) {
  const refs = useRef<Array<HTMLSpanElement | null>>([]);
  useEffect(() => {
    let raf = 0;
    const buf = new Float32Array(BARS);
    const tick = () => {
      const levels = active ? musicLevels(buf) : buf.fill(0.12);
      refs.current.forEach((el, i) => {
        if (el) el.style.transform = `scaleY(${(0.18 + levels[i] * 0.82).toFixed(3)})`;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active]);
  return (
    <span aria-hidden="true" className="inline-flex h-3.5 items-end gap-[2px]">
      {Array.from({ length: BARS }, (_, i) => (
        <span
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          className="block w-[3px] origin-bottom rounded-sm"
          style={{ height: '100%', background: color, transition: 'transform 80ms linear' }}
        />
      ))}
    </span>
  );
}

function useMusic() {
  return useSyncExternalStore(subscribeMusic, getMusicState, getMusicState);
}

interface MusicControlProps {
  accent: string;
  textColor: string;
  textMuted: string;
  surface: string;
  variant: 'pill' | 'start';
}

/**
 * 8.2.6 §7: «пилюля» в редакторе (мини-эквалайзер, бегущая строка, пресеты) и кнопка на стартовом экране с подписью.
 */
export function MusicControl({ accent, textColor, textMuted, surface, variant }: MusicControlProps) {
  const state = useMusic();
  const [open, setOpen] = useState(false);
  const preset = MUSIC_PRESETS[state.preset];
  // Пока пьеса не начата — название пресета; дальше — тональность и темп текущей пьесы.
  const caption = state.track ? `${state.track} · ${MUSIC_PRESETS[state.preset].name} · интеллектуальное звуковое сопровождение` : presetCaption(state.preset);
  const on = state.on;

  if (variant === 'start') {
    return (
      <div className="flex flex-col items-center gap-1" data-testid="music-start" data-playing={state.playing ? '1' : '0'}>
        <button
          type="button"
          onClick={() => setMusicOn(!on)}
          aria-pressed={on}
          aria-label={on ? 'Выключить музыку' : 'Включить музыку'}
          className="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:opacity-90"
          style={{ borderColor: accent, color: textColor, background: surface }}
        >
          <Equalizer color={accent} active={state.playing} />
          {on ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{on ? 'Музыка включена' : 'Включить музыку'}</span>
        </button>
        <span className="text-[11px]" style={{ color: textMuted }}>интеллектуальное звуковое сопровождение</span>
      </div>
    );
  }

  return (
    <div className="relative flex items-center" data-testid="music-pill" data-playing={state.playing ? '1' : '0'}>
      <div
        className="flex h-7 items-center gap-1.5 overflow-hidden rounded-full border pl-2 pr-1"
        style={{ borderColor: accent, background: surface, color: textColor, maxWidth: 260 }}
      >
        <button
          type="button"
          onClick={() => setMusicOn(!on)}
          aria-pressed={on}
          aria-label={on ? 'Выключить музыку' : 'Включить музыку'}
          title={on ? 'Выключить музыку' : 'Включить музыку'}
          className="flex shrink-0 items-center"
        >
          {on ? <Equalizer color={accent} active={state.playing} /> : <VolumeX className="h-3.5 w-3.5" style={{ color: textMuted }} />}
        </button>
        <div className="relative w-[120px] overflow-hidden whitespace-nowrap text-[11px]" title={caption}>
          {/* Текст дублируется: прокрутка на -50% даёт бесшовный цикл. */}
          <span className="inline-flex" style={{ animation: on ? 'music-marquee 14s linear infinite' : 'none' }}>
            <span className="pr-6">{caption}</span>
            <span className="pr-6" aria-hidden="true">{caption}</span>
          </span>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label="Пресеты музыки"
          title="Пресеты музыки"
          className="shrink-0 rounded-full px-1 text-[11px]"
          style={{ color: textMuted }}
        >
          ⋯
        </button>
      </div>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-8 z-50 flex min-w-[180px] flex-col gap-1 rounded-lg border p-1 shadow-lg"
          style={{ background: surface, borderColor: accent, color: textColor }}
        >
          {MUSIC_PRESET_ORDER.map((id: MusicPresetId) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={state.preset === id}
              onClick={() => { setMusicPreset(id); if (!on) setMusicOn(true); setOpen(false); }}
              className="flex items-center justify-between rounded px-2 py-1 text-left text-xs hover:opacity-80"
              style={{ fontWeight: state.preset === id ? 700 : 400 }}
            >
              <span>{MUSIC_PRESETS[id].name}</span>
              <span style={{ color: textMuted }}>{MUSIC_PRESETS[id].bpm} BPM</span>
            </button>
          ))}
          <button type="button" role="menuitem" onClick={() => { setMusicOn(!on); setOpen(false); }} className="flex items-center gap-2 rounded px-2 py-1 text-left text-xs hover:opacity-80">
            {on ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            {on ? 'Выключить музыку' : 'Включить музыку'}
          </button>
        </div>
      )}
    </div>
  );
}
