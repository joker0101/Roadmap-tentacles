// Тесты криптоядра (этап 5.1–5.3): шифрование, escrow, seed-восстановление, смена пароля, ротация ключей.
// Запуск: node tests/crypto.mjs  (нужен только Node; сервер и база не требуются)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as c from '../src/collab/crypto/core.ts';

test('формат шифртекста: { v: 1, alg, nonce, ciphertext } и текст не виден в шифртексте', async () => {
  const key = await c.newContentKey();
  const box = await c.encryptText(key, 'Секретное название узла');
  assert.equal(box.v, 1);
  assert.equal(box.alg, 'XChaCha20-Poly1305');
  assert.equal(typeof box.nonce, 'string');
  assert.equal(typeof box.ciphertext, 'string');
  assert.ok(!JSON.stringify(box).includes('Секретное'), 'открытый текст не должен попадать в шифртекст');
  assert.equal(await c.decryptText(key, box), 'Секретное название узла');
});

test('JSON-документ карты шифруется и расшифровывается; nonce каждый раз новый', async () => {
  const key = await c.newContentKey();
  const doc = { nodes: { a: { title: 'Задача' } } };
  const one = await c.encryptJson(key, doc, 'map:1');
  const two = await c.encryptJson(key, doc, 'map:1');
  assert.notEqual(one.nonce, two.nonce);
  assert.deepEqual(await c.decryptJson(key, one, 'map:1'), doc);
});

test('неверный ключ, повреждённый шифртекст и чужой контекст (aad) отвергаются', async () => {
  const key = await c.newContentKey();
  const other = await c.newContentKey();
  const box = await c.encryptText(key, 'текст', 'node:42');
  await assert.rejects(c.decryptText(other, box, 'node:42'), c.CryptoError);
  await assert.rejects(c.decryptText(key, box, 'node:43'), c.CryptoError);
  const tampered = { ...box, ciphertext: box.ciphertext.slice(0, -4) + 'AAAA' };
  await assert.rejects(c.decryptText(key, tampered, 'node:42'), c.CryptoError);
  await assert.rejects(c.decryptText(key, { ...box, v: 2 }, 'node:42'), c.CryptoError);
});

test('Argon2id: слабые параметры отвергаются (память ≥ 64 MiB, итераций ≥ 3)', async () => {
  const salt = await c.randomBytes(16);
  await assert.rejects(c.deriveMasterKey('pw', salt, { ...c.KDF_PARAMS, memoryKiB: 16384 }), c.CryptoError);
  await assert.rejects(c.deriveMasterKey('pw', salt, { ...c.KDF_PARAMS, iterations: 1 }), c.CryptoError);
  assert.equal(c.KDF_PARAMS.memoryKiB >= 65536 && c.KDF_PARAMS.iterations >= 3 && c.KDF_PARAMS.parallelism === 1, true);
});

test('приватный ключ: вход по паролю расшифровывает, неверный пароль — нет', async () => {
  const pair = await c.generateKeyPair();
  const wrapped = await c.wrapPrivateKey('correct horse 1', pair.privateKey);
  // В хранилище только шифртекст: сам приватный ключ не виден.
  assert.ok(!JSON.stringify(wrapped).includes(await c.toB64(pair.privateKey)));
  const opened = await c.unwrapPrivateKey('correct horse 1', wrapped);
  assert.deepEqual(opened, pair.privateKey);
  await assert.rejects(c.unwrapPrivateKey('wrong password', wrapped), c.CryptoError);
});

test('escrow: копия приватного ключа открывается только приватным ключом восстановления владельца', async () => {
  const recovery = await c.generateRecoveryKey();
  const recoveryPublic = await c.fromB64(recovery.publicKey);
  const user = await c.generateKeyPair();
  const escrow = await c.escrowPrivateKey(recoveryPublic, user.privateKey);
  // Фраза из 24 слов восстанавливает тот же ключ восстановления (офлайн-копия владельца).
  assert.equal(recovery.phrase.split(' ').length, 24);
  const recoveryPrivate = c.privateKeyFromPhrase(recovery.phrase);
  assert.deepEqual(await c.openEscrow(recoveryPublic, recoveryPrivate, escrow), user.privateKey);
  // Чужой ключ не открывает escrow.
  const stranger = await c.generateKeyPair();
  await assert.rejects(c.openEscrow(recoveryPublic, stranger.privateKey, escrow), c.CryptoError);
});

test('seed-фраза пользователя: восстановление без владельца; чужая фраза не подходит', async () => {
  const user = await c.generateKeyPair();
  const expectedPublic = await c.toB64(await c.publicKeyFromPrivate(user.privateKey));
  const phrase = c.phraseFromPrivateKey(user.privateKey);
  assert.equal(phrase.split(' ').length, 24);
  const restored = await c.recoverPrivateKeyFromPhrase(`  ${phrase.toUpperCase()}  `, expectedPublic);
  assert.deepEqual(restored, user.privateKey);

  const stranger = await c.generateKeyPair();
  const strangerPhrase = c.phraseFromPrivateKey(stranger.privateKey);
  await assert.rejects(c.recoverPrivateKeyFromPhrase(strangerPhrase, expectedPublic), c.CryptoError);
  // Опечатка в слове → контрольная сумма фразы не сходится.
  const words = phrase.split(' ');
  words[0] = words[0] === 'abandon' ? 'ability' : 'abandon';
  assert.throws(() => c.privateKeyFromPhrase(words.join(' ')), c.CryptoError);
});

test('подтверждение фразы: 3 случайных слова проверяются', () => {
  const indexes = c.pickCheckIndexes(24, 3);
  assert.equal(indexes.length, 3);
  assert.equal(new Set(indexes).size, 3);
  assert.ok(indexes.every((i) => i >= 0 && i < 24));
  const phrase = 'abandon ability able about above absent absorb abstract absurd abuse access accident account accuse achieve acid acoustic acquire across act action actor actress actual';
  const words = phrase.split(' ');
  assert.equal(c.checkSeedWords(phrase, [0, 5, 23], [words[0], words[5], words[23]]), true);
  assert.equal(c.checkSeedWords(phrase, [0, 5, 23], [words[0], 'wrong', words[23]]), false);
});

test('смена пароля: приватный ключ перешифрован, ключ карты и её содержимое не меняются', async () => {
  const user = await c.generateKeyPair();
  const mapKey = await c.newContentKey();
  const content = await c.encryptJson(mapKey, { title: 'Карта' });
  const wrapped = await c.wrapPrivateKey('old-password-1', user.privateKey);
  const rewrapped = await c.rewrapPrivateKey('old-password-1', 'new-password-2', wrapped);
  await assert.rejects(c.unwrapPrivateKey('old-password-1', rewrapped), c.CryptoError);
  const priv = await c.unwrapPrivateKey('new-password-2', rewrapped);
  assert.deepEqual(priv, user.privateKey);
  assert.deepEqual(await c.decryptJson(mapKey, content), { title: 'Карта' });
});

test('участники карты: ключ карты оборачивается публичным ключом; отозванный не открывает новый ключ (ротация)', async () => {
  const alice = await c.generateKeyPair();
  const bob = await c.generateKeyPair();
  const mapKey = await c.newContentKey();
  const grantAlice = await c.wrapMapKeyFor(alice.publicKey, mapKey);
  const grantBob = await c.wrapMapKeyFor(bob.publicKey, mapKey);
  assert.deepEqual(await c.unwrapMapKey(alice.publicKey, alice.privateKey, grantAlice), mapKey);
  assert.deepEqual(await c.unwrapMapKey(bob.publicKey, bob.privateKey, grantBob), mapKey);

  // Отзыв Bob: новый ключ, содержимое перешифровано, grant Bob не создаётся.
  const oldContent = await c.encryptText(mapKey, 'до отзыва');
  const plain = await c.decryptText(mapKey, oldContent);
  const newKey = await c.newContentKey();
  const newContent = await c.encryptText(newKey, plain);
  const newGrantAlice = await c.wrapMapKeyFor(alice.publicKey, newKey);

  assert.equal(await c.decryptText(newKey, newContent), 'до отзыва');
  // Bob со старым ключом карты больше не читает новое содержимое.
  await assert.rejects(c.decryptText(mapKey, newContent), c.CryptoError);
  // Bob не открывает новый grant Alice.
  await assert.rejects(c.unwrapMapKey(bob.publicKey, bob.privateKey, newGrantAlice), c.CryptoError);
  assert.deepEqual(await c.unwrapMapKey(alice.publicKey, alice.privateKey, newGrantAlice), newKey);
});

test('ключ карты нужной длины; заведомо неверная base64-строка отвергается', async () => {
  const user = await c.generateKeyPair();
  await assert.rejects(c.encryptText(new Uint8Array(16), 'x'), c.CryptoError);
  await assert.rejects(c.fromB64('%%%'), c.CryptoError);
  assert.equal((await c.newContentKey()).length, 32);
  assert.ok(user.publicKey.length === 32);
});
