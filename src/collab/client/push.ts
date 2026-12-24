'use client';

import { api } from './api';
import { sendJson } from './raw-api';

export type PushStatus = 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on';
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
export const iosNeedsInstall = () => isIos() && !isInstalled();
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function pushStatus(): Promise<PushStatus> {
  if (iosNeedsInstall()) return 'needs-install';
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration(), sub = await reg?.pushManager.getSubscription();
  return sub && (await api<{ on: boolean }>('push')).on ? 'on' : 'off';
}
const bytes = (v: string) => Uint8Array.from(atob(v.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export async function enablePush(): Promise<PushStatus> {
  // Разрешение спрашиваем первым делом: Safari принимает запрос только сразу после нажатия.
  if (await Notification.requestPermission() !== 'granted') return pushStatus();
  const [{ publicKey }, reg] = await Promise.all([api<{ publicKey: string }>('push'), navigator.serviceWorker.ready]);
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  let sub: PushSubscription;
  try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) }); }
  catch { throw new Error('Браузер не смог подключиться к своему сервису уведомлений. Проверьте интернет или попробуйте другой браузер.'); }
  await api('push', sendJson('POST', { endpoint: sub.endpoint }));
  return 'on';
}
export async function disablePush(): Promise<PushStatus> {
  await api('push', { method: 'DELETE' });
  await (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.unsubscribe();
  return 'off';
}
