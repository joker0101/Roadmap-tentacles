import { useEffect, useState } from 'react';

/** Брейкпоинты 8.08: мобильный <768, планшет 768–1024, десктоп >1024. */
export type DeviceClass = 'mobile' | 'tablet' | 'desktop';
export type Orientation = 'portrait' | 'landscape';

export const MOBILE_MAX = 768;
export const TABLET_MAX = 1024;

export function deviceClassOf(width: number): DeviceClass {
  if (width < MOBILE_MAX) return 'mobile';
  if (width <= TABLET_MAX) return 'tablet';
  return 'desktop';
}

export function getDeviceClass(): DeviceClass {
  if (typeof window === 'undefined') return 'desktop';
  return deviceClassOf(window.innerWidth);
}

export function getOrientation(): Orientation {
  if (typeof window === 'undefined') return 'landscape';
  return window.innerHeight >= window.innerWidth ? 'portrait' : 'landscape';
}

export function isCoarsePointer(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

export interface DeviceInfo {
  width: number;
  height: number;
  deviceClass: DeviceClass;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  orientation: Orientation;
  isTouch: boolean;
}

function readDevice(): DeviceInfo {
  const width = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const height = typeof window === 'undefined' ? 800 : window.innerHeight;
  const deviceClass = deviceClassOf(width);
  return {
    width,
    height,
    deviceClass,
    isMobile: deviceClass === 'mobile',
    isTablet: deviceClass === 'tablet',
    isDesktop: deviceClass === 'desktop',
    orientation: height >= width ? 'portrait' : 'landscape',
    isTouch: isCoarsePointer() || 'ontouchstart' in window,
  };
}

/** JS-детектор устройства: user-agent + viewport, обновляется при повороте/ресайзе. */
export function useDevice(): DeviceInfo {
  const [info, setInfo] = useState<DeviceInfo>(readDevice);
  useEffect(() => {
    const onResize = () => setInfo(readDevice());
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  return info;
}

/** Snap-to-grid при отпускании узла (опционально, по умолчанию выкл). */
export const SNAP_KEY = 'tentacles-snap-grid';
/** 8.1.1: шаг сетки 50×50 (было 20). Сохранённые настройки привязки не меняются — меняется только шаг. */
export const SNAP_GRID = 50;

export function isSnapEnabled(): boolean {
  try {
    return localStorage.getItem(SNAP_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSnapEnabled(on: boolean) {
  try {
    localStorage.setItem(SNAP_KEY, on ? '1' : '0');
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent('tentacles:snap', { detail: { on } }));
}

export function snapPoint(x: number, y: number): { x: number; y: number } {
  return { x: Math.round(x / SNAP_GRID) * SNAP_GRID, y: Math.round(y / SNAP_GRID) * SNAP_GRID };
}

/** Вибрация при long press, если устройство поддерживает. */
export function vibrate(pattern: number | number[] = 50) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* ignore */
  }
}
