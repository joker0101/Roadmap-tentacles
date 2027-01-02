import type { MapAppearance, SwayPrefs } from '../types/mindmap';

/**
 * 8.2.7 §3: шевеление ветвей, настройки на ПК.
 * Телефон: настройки не применяются (значения по умолчанию, постоянного шевеления нет).
 * Условия телефона — те же, что у низкопроизводительного режима в App (тач + узкий экран).
 */
export function isPhoneUi(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true && window.innerWidth < 960;
}

export interface SwayParams { speed: number; amp: number; always: boolean }

const clamp2 = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(2, Math.max(0, value)) : fallback);

/** speed и amp — множители 0…2 (1 = прежнее поведение). always — шевеление без выделения. */
export function swayParams(appearance: Partial<MapAppearance> & SwayPrefs, phone = isPhoneUi()): SwayParams {
  if (phone) return { speed: 1, amp: 1, always: false };
  return { speed: clamp2(appearance.branchSwaySpeed, 1), amp: clamp2(appearance.branchSwayAmp, 1), always: appearance.branchSwayAlways === true };
}
