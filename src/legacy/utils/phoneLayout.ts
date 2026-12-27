// 8.2.0 этап 4Б: один критерий «телефон» для CSS (globals.css) и для JS.
// Портрет до 767px; ландшафт телефона — низкая высота (≤520px) и сенсорный ввод.
import { useEffect, useState } from 'react';

export const PHONE_QUERY =
  '(max-width: 767px) and (orientation: portrait), (max-height: 520px) and (orientation: landscape) and (pointer: coarse)';

export function isPhoneNow(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(PHONE_QUERY).matches;
}

export function usePhoneLayout(): boolean {
  const [phone, setPhone] = useState(isPhoneNow);
  useEffect(() => {
    const mq = window.matchMedia(PHONE_QUERY);
    const onChange = () => setPhone(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return phone;
}

/** Портрет ли сейчас (перерисовывает при повороте). */
export function usePortrait(): boolean {
  const [portrait, setPortrait] = useState(() => typeof window === 'undefined' || window.matchMedia('(orientation: portrait)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(orientation: portrait)');
    const onChange = () => setPortrait(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return portrait;
}
