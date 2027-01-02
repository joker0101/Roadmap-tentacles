/**
 * 8.2.7 §5: журнал приложения для владельца. Кольцевой буфер на 500 записей в localStorage.
 * В журнале НЕТ содержимого карт и текстов пользователя: только время, уровень, источник, короткий код
 * и сообщение без цитат (кавычечные фрагменты заменяются на «…») и не длиннее 160 символов.
 */
export type AppLogLevel = 'info' | 'warn' | 'error';
export type AppLogSource = 'runtime' | 'sync' | 'ai' | 'save' | '3d' | 'app';
export interface AppLogEntry { t: string; level: AppLogLevel; source: AppLogSource; code: string; msg: string }

const KEY = 'tentacles-app-log-v1';
const LIMIT = 500;
const MSG_MAX = 160;

/** Убирает всё, что может быть содержимым карты: цитаты, переводы строк, лишнюю длину. */
export function sanitizeMessage(text: unknown): string {
  const raw = typeof text === 'string' ? text : text instanceof Error ? `${text.name}: ${text.message}` : String(text ?? '');
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/(['"«“„`])[^'"»”“`]*(['"»”`])/g, '$1…$2')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MSG_MAX);
}

export function readAppLog(): AppLogEntry[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((e): e is AppLogEntry => Boolean(e && typeof e === 'object')).slice(-LIMIT) : [];
  } catch { return []; }
}

function write(entries: AppLogEntry[]) {
  try { localStorage.setItem(KEY, JSON.stringify(entries.slice(-LIMIT))); } catch { /* места нет: журнал живёт до перезагрузки */ }
}

export function logEvent(level: AppLogLevel, source: AppLogSource, code: string, detail?: unknown) {
  const entry: AppLogEntry = { t: new Date().toISOString(), level, source, code: sanitizeMessage(code).slice(0, 60), msg: sanitizeMessage(detail ?? '') };
  write([...readAppLog(), entry]);
}

export function clearAppLog() { write([]); }

export function appLogText(entries: AppLogEntry[] = readAppLog()): string {
  const head = `Журнал ТЕНТАКЛИ · записей: ${entries.length} · сформирован ${new Date().toISOString()}`;
  return [head, ...entries.map((e) => `${e.t} [${e.level}] ${e.source} ${e.code}${e.msg ? ` — ${e.msg}` : ''}`)].join('\n');
}

let installed = false;
/** Подключает глобальные обработчики один раз: необработанные ошибки и отказы промисов. */
export function installAppLog() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => logEvent('error', 'runtime', e.error?.name || 'error', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => logEvent('error', 'runtime', (e.reason as Error | undefined)?.name || 'unhandledrejection', e.reason));
}
