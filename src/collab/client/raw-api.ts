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

/** Таймаут запроса: обычный ~15 с, отправка правок/вложений ~30 с. Без таймаута зависший запрос блокировал бы очередь синхронизации. */
export function timeoutFor(init?: RequestInit): number {
  const method = (init?.method || 'GET').toUpperCase();
  return method === 'GET' || method === 'HEAD' ? 15000 : 30000;
}

/**
 * Запрос без расшифровки. Приложение использует api() из ./api.
 * Ошибки разделены: нет сети → status 0 («Нет связи»), таймаут → 408 («Сервер не ответил вовремя»).
 * Вызывающий код по статусу решает, что показать и нужен ли черновик.
 */
export async function rawFetch(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set('X-Device-Id', deviceId());
  const controller = new AbortController();
  const limit = setTimeout(() => controller.abort(), timeoutFor(init));
  // Внешний сигнал (отмена пользователем) тоже прерывает запрос.
  const outer = init?.signal;
  const onOuter = () => controller.abort();
  if (outer) { if (outer.aborted) controller.abort(); else outer.addEventListener('abort', onOuter, { once: true }); }
  try { return await fetch(`/api/board/${path}`, { cache: 'no-store', ...init, headers, signal: controller.signal }); }
  catch (error) {
    if (outer?.aborted) throw error;
    if (controller.signal.aborted) throw new RequestFailure(408, 'Сервер не ответил вовремя.');
    throw new RequestFailure(0, 'Нет связи с сервером.');
  }
  finally { clearTimeout(limit); outer?.removeEventListener('abort', onOuter); }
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
