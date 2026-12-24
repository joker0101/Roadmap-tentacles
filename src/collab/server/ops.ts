import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ApiError } from './http';
import { getAccount } from './accounts';
import { logSecurity } from './security';

/**
 * Резервные копии из кабинета владельца.
 *
 * Сам бэкап делает отдельный контейнер `backup` (pg_dump + tar, см. backup-loop.sh).
 * Приложение лишь кладёт запрос в очередь data/backups/.queue, а контейнер выполняет его
 * и пишет результат в файл .done. Так контейнеру приложения не нужны docker и pg_dump.
 */

const BACKUP_ROOT = process.env.BACKUP_DIR?.trim()
  ? resolve(/* turbopackIgnore: true */ process.env.BACKUP_DIR!.trim())
  : join(process.cwd(), 'data', 'backups');
const backupPath = (...parts: string[]) => join(/* turbopackIgnore: true */ BACKUP_ROOT, ...parts);

const QUEUE_DIR = backupPath('.queue');
const HEARTBEAT_FILE = join(QUEUE_DIR, 'heartbeat');
const LAST_AUTO_FILE = join(QUEUE_DIR, 'last-auto');
const DB_FILE = /^tentacles-backup-[0-9-]+\.sql$/;
const ATTACHMENTS_FILE = /^attachments-[0-9-]+\.tar\.gz$/;
// nginx ждёт ответ до 60 секунд, поэтому ждём результат не дольше 50 секунд.
const WAIT_MS = 50_000;
const AUTO_EVERY_S = 24 * 3600;

async function requireOwner(profileId: string) {
  const account = await getAccount(profileId);
  if (!account.isAdmin) throw new ApiError(403, 'Резервные копии доступны только владельцу сервера.');
}

async function readText(path: string) {
  try { return (await readFile(path, 'utf8')).trim(); } catch { return null; }
}

async function serviceRunning() {
  const beat = Number(await readText(HEARTBEAT_FILE));
  return Number.isFinite(beat) && beat > 0 && Date.now() / 1000 - beat < 90;
}

export async function listBackups(profileId: string) {
  await requireOwner(profileId);
  const running = await serviceRunning();
  const lastAuto = Number(await readText(LAST_AUTO_FILE)) || 0;
  let names: string[] = [];
  try { names = await readdir(BACKUP_ROOT); } catch { names = []; }

  const describe = async (name: string) => {
    const info = await stat(backupPath(name)).catch(() => null);
    return info ? { file: name, sizeBytes: info.size, createdAt: info.mtime.toISOString() } : null;
  };
  const newestFirst = (a: { file: string } | null, b: { file: string } | null) => (b && a && b.file > a.file ? 1 : -1);
  const databases = (await Promise.all(names.filter((n) => DB_FILE.test(n)).map(describe))).filter(Boolean).sort(newestFirst);
  const attachments = (await Promise.all(names.filter((n) => ATTACHMENTS_FILE.test(n)).map(describe))).filter(Boolean).sort(newestFirst);

  return {
    serviceRunning: running,
    autoEveryHours: AUTO_EVERY_S / 3600,
    lastAutoAt: lastAuto ? new Date(lastAuto * 1000).toISOString() : null,
    nextAutoAt: lastAuto ? new Date((lastAuto + AUTO_EVERY_S) * 1000).toISOString() : null,
    databases,
    attachments,
  };
}

/** Ставит задачу в очередь и ждёт результат (до WAIT_MS). */
export async function runBackupJob(profileId: string, action: 'backup' | 'restore', file?: string, waitMs = WAIT_MS) {
  await requireOwner(profileId);
  if (action === 'restore' && (!file || !DB_FILE.test(file))) throw new ApiError(400, 'Выберите файл резервной копии базы данных.');
  if (action === 'restore' && !(await stat(backupPath(file!)).catch(() => null))) {
    throw new ApiError(404, 'Файл резервной копии не найден на диске.');
  }
  if (!(await serviceRunning())) {
    throw new ApiError(503, 'Служба резервного копирования не запущена. Запустите программу заново (start.bat): сервис backup должен работать.');
  }

  const id = randomUUID();
  await mkdir(QUEUE_DIR, { recursive: true });
  await writeFile(join(QUEUE_DIR, `${id}.req`), action === 'restore' ? `restore ${file}\n` : 'backup\n', 'utf8');
  await logSecurity({
    type: action === 'restore' ? 'backup_restore' : 'backup_run',
    profileId,
    detail: action === 'restore' ? `восстановление из ${file}` : 'ручной запуск резервного копирования',
  });

  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    const done = await readText(join(QUEUE_DIR, `${id}.done`));
    if (done !== null) {
      await rm(join(QUEUE_DIR, `${id}.done`), { force: true });
      const [status, ...rest] = done.split('|');
      return { ok: status === 'ok', message: rest.join('|') || (status === 'ok' ? 'Готово' : 'Ошибка') };
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 1000));
  }
  return { ok: true, pending: true, message: 'Операция ещё выполняется. Обновите список через минуту.' };
}
