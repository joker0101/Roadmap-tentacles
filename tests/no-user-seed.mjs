// 1. У пользователей нет фраз из слов: ни в интерфейсе, ни в API. Ключ создаётся сразу после регистрации.
import { readdirSync, readFileSync } from 'node:fs';
import { assert, core, done, owner, recoveryKey, rows, user } from './lib-805.mjs';
const dir = new URL('../src/collab/client/', import.meta.url);
for (const f of readdirSync(dir).filter((f) => /\.tsx?$/.test(f))) {
  const s = readFileSync(new URL(f, dir), 'utf8');
  assert(!/seedPhrase|confirmSeed|unlockWithPhrase|resetByPhrase|PhraseCard/.test(s), `${f}: остался код фраз`);
  if (!['RecoveryDesk.tsx', 'ServerEncryption.tsx'].includes(f)) assert(!/24 слов|seed-фраз|фразу? из/i.test(s), `${f}: остался текст о фразе`);
}
const o = await owner(); await recoveryKey(o);
const u = await user(o, 'seedless');
await u.go('auth/phrase/view', { login: u.login }, 404);
const mine = await u.go('keys');
assert.equal(mine.keys.hasEscrow, true); assert.equal(mine.keys.hasWord, true);
assert.equal(Buffer.compare(await core.unwrapPrivateKey(u.password, mine.keys.wrap), Buffer.from(u.pair.privateKey)), 0, 'пароль открывает ключ');
await assert.rejects(core.unwrapPrivateKey('не тот', mine.keys.wrap));
const [p] = await rows('select password_hash, secret_hash from board_profiles where id=$1', [u.id]);
assert(!p.secret_hash.includes(u.word)); assert(!p.password_hash.includes(u.password));
await done('фраз у пользователей нет, ключ открывается паролем, слово и пароль лежат хэшами.');
