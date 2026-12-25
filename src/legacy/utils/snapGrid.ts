'use client';
import { useEffect, useState } from 'react';
import { isSnapEnabled, setSnapEnabled } from './device';

/** Состояние «Привязка к сетке»: читается из localStorage (переживает F5) и обновляется по событию tentacles:snap. */
export function useSnapGrid(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(isSnapEnabled());
    const onChange = (e: Event) => setOn(Boolean((e as CustomEvent<{ on: boolean }>).detail?.on));
    window.addEventListener('tentacles:snap', onChange);
    return () => window.removeEventListener('tentacles:snap', onChange);
  }, []);
  return [on, setSnapEnabled];
}
