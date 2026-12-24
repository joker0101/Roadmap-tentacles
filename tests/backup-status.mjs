// Проверка службы резервного копирования (этап 4, багфикс 1.1).
// 1) compose.yaml не содержит интерполяции переменной f (раньше давала WARN и ломала запуск службы);
// 2) приложение и служба backup используют один и тот же путь heartbeat;
// 3) backup-loop.sh запускается, пишет heartbeat и делает дамп + архив вложений;
// 4) ротация: остаётся не более 7 дампов и 7 архивов.
// Запуск: node tests/backup-status.mjs   (нужен только sh; pg_dump подменяется заглушкой)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function stubDir() {
  const dir = mkdtempSync(join(tmpdir(), 'ts-pgstub-'));
  // Заглушка pg_dump: пишет файл, указанный после -f.
  const stub = join(dir, 'pg_dump');
  writeFileSync(stub, '#!/bin/sh\nout=""\nwhile [ $# -gt 0 ]; do if [ "$1" = "-f" ]; then out="$2"; shift; fi; shift; done\necho "-- stub dump" > "$out"\n');
  chmodSync(stub, 0o755);
  return dir;
}

test('compose.yaml: переменная цикла экранирована как $$f (нет WARN про переменную f)', () => {
  const compose = readFileSync(join(root, 'compose.yaml'), 'utf8');
  const bad = compose.split('\n').filter((line) => /(?<!\$)\$f\b/.test(line));
  assert.deepEqual(bad, [], 'найдены незаэкранированные $f: ' + bad.join(' | '));
  assert.ok(compose.includes('/scripts/$$f'));
});

test('путь heartbeat совпадает у приложения (ops.ts) и службы (backup-loop.sh)', () => {
  const ops = readFileSync(join(root, 'src/collab/server/ops.ts'), 'utf8');
  const loop = readFileSync(join(root, 'backup-loop.sh'), 'utf8');
  assert.match(ops, /backupPath\('\.queue'\)/);
  assert.match(ops, /join\(QUEUE_DIR, 'heartbeat'\)|HEARTBEAT_FILE = join\(QUEUE_DIR, 'heartbeat'\)/);
  assert.match(loop, /QUEUE="\$BACKUP_DIR\/\.queue"/);
  assert.match(loop, /\$QUEUE\/heartbeat"/);
});

test('backup-loop.sh: heartbeat свежий, создаётся дамп и архив вложений', async () => {
  const work = mkdtempSync(join(tmpdir(), 'ts-backup-'));
  const backups = join(work, 'backups');
  const attachments = join(work, 'attachments');
  mkdirSync(join(attachments, 'chat'), { recursive: true });
  writeFileSync(join(attachments, 'chat', 'file.txt'), 'вложение');
  const env = { ...process.env, PATH: `${stubDir()}:${process.env.PATH}`, BACKUP_DIR: backups, ATTACHMENTS_DIR: attachments, SCRIPT_DIR: root, BACKUP_INTERVAL_SECONDS: '86400' };
  const child = spawn('sh', [join(root, 'backup-loop.sh')], { env, stdio: 'pipe' });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  try {
    await sleep(4000);
    const heartbeat = join(backups, '.queue', 'heartbeat');
    assert.ok(existsSync(heartbeat), 'heartbeat не создан: ' + output);
    const ageSeconds = Date.now() / 1000 - Number(readFileSync(heartbeat, 'utf8').trim());
    assert.ok(ageSeconds < 90, `heartbeat устарел на ${ageSeconds} с`);
    const names = readdirSync(backups);
    assert.ok(names.some((n) => /^tentacles-backup-[0-9-]+\.sql$/.test(n)), 'дамп не создан: ' + names.join(','));
    assert.ok(names.some((n) => /^attachments-[0-9-]+\.tar\.gz$/.test(n)), 'архив вложений не создан: ' + names.join(','));
  } finally {
    child.kill('SIGTERM');
  }
});

test('ротация: после 9 копий остаётся не более 7 дампов и 7 архивов', () => {
  const work = mkdtempSync(join(tmpdir(), 'ts-rotate-'));
  const backups = join(work, 'backups');
  const attachments = join(work, 'attachments');
  mkdirSync(backups, { recursive: true });
  mkdirSync(attachments, { recursive: true });
  writeFileSync(join(attachments, 'a.txt'), 'x');
  for (let day = 1; day <= 9; day += 1) {
    const stamp = `2020-01-0${day}-10-00`;
    writeFileSync(join(backups, `tentacles-backup-${stamp}.sql`), '-- old');
    writeFileSync(join(backups, `attachments-${stamp}.tar.gz`), 'old');
  }
  const env = { ...process.env, PATH: `${stubDir()}:${process.env.PATH}`, BACKUP_DIR: backups, ATTACHMENTS_DIR: attachments };
  const db = spawnSync('sh', [join(root, 'backup-db.sh'), backups], { env, encoding: 'utf8' });
  assert.equal(db.status, 0, db.stderr);
  const att = spawnSync('sh', [join(root, 'backup-attachments.sh'), backups], { env, encoding: 'utf8' });
  assert.equal(att.status, 0, att.stderr);

  const names = readdirSync(backups);
  const dumps = names.filter((n) => /^tentacles-backup-[0-9-]+\.sql$/.test(n));
  const archives = names.filter((n) => /^attachments-[0-9-]+\.tar\.gz$/.test(n));
  assert.ok(dumps.length <= 7, `дампов ${dumps.length}`);
  assert.ok(archives.length <= 7, `архивов ${archives.length}`);
  // Самые новые сохраняются, самые старые удаляются.
  assert.ok(!dumps.includes('tentacles-backup-2020-01-01-10-00.sql'));
  assert.ok(statSync(join(backups, dumps[0])).size > 0);
});
