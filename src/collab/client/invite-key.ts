'use client';

import { addMapKey, keyFromHash, loadKeys } from './keyring';

/** Ключ карты из ссылки-приглашения (#invite=…&map=…&v=…&key=…). Часть адреса после # браузер на сервер не отправляет. */
const STORE = 'tentacles-invite-key';
function remember() {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const map = hash.get('map'), key = hash.get('key');
  if (!hash.get('invite') || !map || !key) return;
  try { sessionStorage.setItem(STORE, JSON.stringify({ map, key, v: Number(hash.get('v')) || 1 })); } catch { /* private mode */ }
}
if (typeof window !== 'undefined') { remember(); window.addEventListener('hashchange', remember); }

/** Вызывается после входа или присоединения: ключ сохраняется на устройстве и в аккаунте. */
export async function claimInviteKey() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE) || 'null') as { map: string; key: string; v: number } | null;
    if (!saved) return;
    const key = await keyFromHash(saved.key);
    if (!key) return;
    await loadKeys(true);
    await addMapKey(saved.map, saved.v, key);
    sessionStorage.removeItem(STORE);
  } catch { /* ключ выдаст владелец, когда откроет карту */ }
}
