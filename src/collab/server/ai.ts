import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { AI_PURPOSES, isCloudModel, isLocalTarget, type AiPurpose, type AiStatus } from '../ai-text';
import type { Profile } from '../protocol';
import { ApiError } from './http';
import { logSecurity, requestMeta } from './security';

/**
 * Прокси к Ollama на этом же компьютере. Текст запроса и ответа проходит через память процесса и нигде
 * не записывается: ни в журнал, ни в консоль, ни в базу. В журнал безопасности идёт только факт обращения.
 */
const MAX_WAIT_MS = 15 * 60_000;
const PING_MS = 10_000;
export const MAX_AI_BYTES = 512 * 1024;

const setting = (name: string, fallback: string) => process.env[name]?.trim() || fallback;
export function aiConfig() {
  const url = new URL(setting('OLLAMA_URL', 'http://localhost:11434'));
  // В контейнере localhost — это сам контейнер. Ollama работает на компьютере, где запущен Docker.
  if (process.env.TENTACLES_IN_DOCKER === '1' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) url.hostname = 'host.docker.internal';
  return {
    enabled: !/^(0|false|no|off)$/i.test(setting('OLLAMA_ENABLED', 'true')),
    url, model: setting('OLLAMA_MODEL', 'qwen3.8:27b'),
    numCtx: Math.min(262_144, Math.max(2048, Number(setting('OLLAMA_NUM_CTX', '16384')) || 16_384)),
  };
}
const OFFLINE = 'ИИ недоступен: запустите Ollama.';
const START_HINT = 'Запустите Ollama на компьютере с сервером ТЕНТАКЛИ и проверьте адрес OLLAMA_URL.';
function checked() {
  const config = aiConfig();
  if (!config.enabled) throw new ApiError(503, 'ИИ выключен в настройках сервера.', { code: 'ai_disabled', hint: 'Владелец сервера может включить его: OLLAMA_ENABLED=true в .env.docker.' });
  if (!isLocalTarget(config.url.hostname)) throw new ApiError(503, 'OLLAMA_URL ведёт за пределы домашней сети. ИИ работает только с локальным Ollama.', { code: 'ai_not_local' });
  if (isCloudModel(config.model)) throw new ApiError(503, `Модель ${config.model} работает в облаке. Укажите локальную модель в OLLAMA_MODEL.`, { code: 'ai_not_local' });
  return config;
}

/** node:http, а не fetch: у fetch жёсткий предел ожидания первого ответа, а большая модель может думать дольше. */
function call(path: string, body: unknown, signal: AbortSignal, timeout: number) {
  const { url } = aiConfig();
  return new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
    const target = new URL(path, url);
    const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = send(target, { method: body ? 'POST' : 'GET', signal, timeout, headers: body ? { 'Content-Type': 'application/json' } : {} }, resolve);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

/**
 * 8.09 П4: прогрев модели. Пустой запрос к /api/generate с keep_alive: Ollama загружает модель в видеопамять
 * и держит её заданное время. Ответ не читаем; ошибки не пробрасываем — прогрев необязательный.
 */
export async function warmAi(): Promise<{ ready: boolean; warmed: boolean }> {
  const config = checked();
  const status = await aiStatus();
  if (!status.ready) return { ready: false, warmed: false };
  try {
    const res = await call('/api/generate', { model: config.model, prompt: '', stream: false, keep_alive: '30m' }, AbortSignal.timeout(120_000), 120_000);
    const ok = res.statusCode === 200;
    res.resume();
    return { ready: true, warmed: ok };
  } catch { return { ready: true, warmed: false }; }
}

/** 8.09 П7: сколько видеопамяти занимает загруженная модель (Ollama /api/ps, поле size_vram). Ошибка — null, это не сбой ИИ. */
async function vramOf(model: string): Promise<number | null> {
  try {
    const res = await call('/api/ps', null, AbortSignal.timeout(3000), 3000);
    let text = ''; for await (const part of res) text += String(part);
    const loaded = (JSON.parse(text) as { models?: Array<{ name?: string; model?: string; size_vram?: number }> }).models ?? [];
    const entry = loaded.find((m) => m.name === model || m.model === model || m.name === `${model}:latest`);
    return typeof entry?.size_vram === 'number' && entry.size_vram > 0 ? entry.size_vram : null;
  } catch { return null; }
}

let cached: { at: number; value: AiStatus } | null = null;
export async function aiStatus(): Promise<AiStatus> {
  const { model } = aiConfig();
  try { checked(); } catch (e) { const x = e as ApiError; return { enabled: x.details?.code !== 'ai_disabled', online: false, ready: false, model, message: x.message, hint: String(x.details?.hint ?? '') }; }
  if (cached && Date.now() - cached.at < 4000) return cached.value;
  let value: AiStatus = { enabled: true, online: false, ready: false, model, message: OFFLINE, hint: START_HINT, vramUsed: null };
  try {
    const res = await call('/api/tags', null, AbortSignal.timeout(3000), 3000);
    let text = ''; for await (const part of res) text += String(part);
    const names = ((JSON.parse(text) as { models?: Array<{ name?: string }> }).models ?? []).map((m) => m.name ?? '');
    const ready = names.some((n) => n === model || n === `${model}:latest`);
    value = { enabled: true, online: true, ready, model, message: ready ? '' : `В Ollama нет модели ${model}.`, hint: ready ? '' : `Скачайте её командой: ollama pull ${model}`, vramUsed: ready ? await vramOf(model) : null };
  } catch { /* Ollama не отвечает */ }
  cached = { at: Date.now(), value };
  return value;
}

export interface AiRun {
  kind: 'generate' | 'chat';
  purpose: AiPurpose;
  /** В запросе есть расшифрованное содержимое карты или чата. */
  content: boolean;
  /** Одно действие человека, даже если запросов много (перевод карты). */
  batch: string;
  system?: string; prompt?: string;
  messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  json?: boolean; stream?: boolean;
}

const logged = new Map<string, number>();
async function record(req: Request, actor: Profile, scope: string, run: AiRun) {
  if (!run.content) return;
  const key = `${actor.id}:${scope}:${run.purpose}:${run.batch}`, now = Date.now();
  for (const [k, at] of logged) if (now - at > 3600_000) logged.delete(k);
  if (logged.has(key)) return;
  logged.set(key, now);
  await logSecurity({ type: 'ai_content', profileId: actor.id, detail: `${AI_PURPOSES[run.purpose]} · ${scope === 'chat' ? 'переписка в чате' : scope === 'local' ? 'карта только на этом устройстве' : `карта ${scope}`}`, ...requestMeta(req) });
}

const active = new Map<string, number>();
/**
 * Ответ построчно: {"t":"…"} — кусок текста, {"ping":1} — модель ещё думает, {"done":true} или {"error":"…"}.
 * Пустые строки-напоминания не дают браузеру, nginx и туннелю оборвать долгий запрос.
 */
export async function runAi(req: Request, actor: Profile, scope: string, run: AiRun): Promise<Response> {
  const config = checked();
  if ((active.get(actor.id) ?? 0) >= 3) throw new ApiError(429, 'ИИ ещё отвечает на прошлые запросы. Дождитесь ответа или остановите их.');
  const status = await aiStatus();
  if (!status.ready) throw new ApiError(503, status.message, { code: status.online ? 'ai_no_model' : 'ai_offline', hint: status.hint });
  await record(req, actor, scope, run);
  active.set(actor.id, (active.get(actor.id) ?? 0) + 1);
  const stop = new AbortController(), abort = () => stop.abort();
  req.signal.addEventListener('abort', abort);
  let freed = false;
  const free = () => { if (freed) return; freed = true; req.signal.removeEventListener('abort', abort); active.set(actor.id, Math.max(0, (active.get(actor.id) ?? 1) - 1)); };
  const options = { num_ctx: config.numCtx, ...(run.purpose === 'translate' || run.purpose === 'icon' || run.purpose === 'svgicon' ? { temperature: .2 } : {}) };
  const common = { model: config.model, think: false, stream: Boolean(run.stream), options };
  const body = run.kind === 'chat' ? { ...common, messages: run.messages } : { ...common, system: run.system, prompt: run.prompt, ...(run.json ? { format: 'json' } : {}) };
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(out) {
      const line = (value: unknown) => { try { out.enqueue(enc.encode(`${JSON.stringify(value)}\n`)); } catch { /* вкладку закрыли */ } };
      line({ ping: 1 });
      const ping = setInterval(() => line({ ping: 1 }), PING_MS);
      try {
        const res = await call(run.kind === 'chat' ? '/api/chat' : '/api/generate', body, stop.signal, MAX_WAIT_MS);
        if (res.statusCode !== 200) { res.resume(); line({ error: res.statusCode === 404 ? `В Ollama нет модели ${config.model}.` : `Ollama ответила ошибкой ${res.statusCode}.`, code: 'ai_failed' }); return; }
        const read = (text: string) => {
          if (!text.trim()) return;
          const part = JSON.parse(text) as { response?: string; message?: { content?: string }; error?: string };
          if (part.error) throw new Error('ollama');
          const t = part.response ?? part.message?.content;
          if (t) line({ t });
        };
        res.setEncoding('utf8');
        let rest = '';
        for await (const chunk of res) { const rows = (rest + String(chunk)).split('\n'); rest = rows.pop() ?? ''; rows.forEach(read); }
        read(rest);
        line({ done: true });
      } catch { if (!stop.signal.aborted) { cached = null; line({ error: 'Связь с Ollama прервалась. Повторите запрос.', code: 'ai_offline' }); } }
      finally { clearInterval(ping); free(); try { out.close(); } catch { /* уже закрыт */ } }
    },
    cancel() { stop.abort(); free(); },
  });
  return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'private, no-store, no-transform', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' } });
}
