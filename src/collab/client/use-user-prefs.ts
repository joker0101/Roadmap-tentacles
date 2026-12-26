'use client';
// 8.09 П5: личный фон пользователя. Накладывается на фон карты только у владельца; общий документ не меняется.
import { useCallback, useEffect, useState } from 'react';
import type { MapBackground } from '@/legacy/types/mindmap';
import { api, sendJson } from './api';

export function useUserPrefs() {
  const [background, setBackground] = useState<MapBackground | null>(null);
  useEffect(() => {
    let alive = true;
    api<{ prefs: { background: MapBackground } | null }>('user-prefs')
      .then((d) => { if (alive) setBackground(d.prefs?.background ?? null); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const save = useCallback((next: MapBackground | null) => {
    setBackground(next);
    void api('user-prefs', sendJson('PUT', { background: next })).catch(() => {});
  }, []);
  return { background, save };
}
