import { newId } from '../protocol';

export class RequestFailure extends Error {
  constructor(public status: number, message: string, public details: Record<string, unknown> = {}) { super(message); }
}

const DEVICE_KEY = 'tentacles_device_id';
let memoryId = '';
/** Постоянный id этого браузера: переживает F5, выход из аккаунта и повторный переход по ссылке. */
export function deviceId(): string {
  try {
    const saved = localStorage.getItem(DEVICE_KEY);
    if (saved && /^[0-9a-f-]{36}$/i.test(saved)) return saved;
    const made = memoryId || newId();
    localStorage.setItem(DEVICE_KEY, made);
    return (memoryId = made);
  } catch { return (memoryId ||= newId()); }
}

/** Запрос без расшифровки. Приложение использует api() из ./api. */
export async function rawFetch(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set('X-Device-Id', deviceId());
  try { return await fetch(`/api/board/${path}`, { cache: 'no-store', ...init, headers }); }
  catch { throw new RequestFailure(0, 'Нет связи с сервером.'); }
}
export async function rawApi<T>(path: string, init?: RequestInit): Promise<T> {
  const reply = await rawFetch(path, init);
  if (reply.status === 204) return null as T;
  const body = await reply.json().catch(() => null);
  if (!reply.ok) throw new RequestFailure(reply.status, body?.error || 'Сервер временно недоступен.', body ?? {});
  if (!body) throw new RequestFailure(502, 'Сервер вернул неожиданный ответ.');
  return body as T;
}
export const sendJson = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
