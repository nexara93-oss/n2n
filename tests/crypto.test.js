const test = require('node:test');
const assert = require('node:assert/strict');
const {
  encryptText,
  decryptText,
  encryptBuffer,
  decryptBuffer,
  randomId,
  sha256
} = require('../src/crypto');

test('encrypts and decrypts Arabic text without loss', () => {
  const text = 'مرحبًا بك في N2N Chat 👋';
  const payload = encryptText(text);
  assert.ok(payload.enc);
  assert.ok(payload.iv);
  assert.ok(payload.tag);
  assert.notEqual(payload.enc, text);
  assert.equal(decryptText(payload.enc, payload.iv, payload.tag), text);
});

test('returns an empty string for empty or invalid text payloads', () => {
  assert.deepEqual(encryptText(''), { enc: null, iv: null, tag: null });
  assert.equal(decryptText(null, null, null), '');
  assert.equal(decryptText('bad', 'bad', 'bad'), '');
});

test('rejects tampered text payloads', () => {
  const payload = encryptText('secret');
  const tampered = Buffer.from(payload.enc, 'base64');
  tampered[0] ^= 0xff;
  assert.equal(decryptText(tampered.toString('base64'), payload.iv, payload.tag), '');
});

test('encrypts and decrypts binary attachments', () => {
  const original = Buffer.from('PDF-like payload\0with binary bytes');
  const encrypted = encryptBuffer(original);
  assert.ok(encrypted.length > original.length);
  assert.deepEqual(decryptBuffer(encrypted), original);
  assert.notDeepEqual(encrypted, original);
});

test('rejects invalid encrypted binary payloads', () => {
  assert.throws(() => decryptBuffer(Buffer.alloc(10)), /Invalid encrypted payload/);
});

test('generates unique identifiers and stable hashes', () => {
  assert.notEqual(randomId(), randomId());
  assert.match(randomId(), /^[0-9a-f-]{36}$/);
  assert.equal(sha256('n2n'), sha256('n2n'));
  assert.notEqual(sha256('n2n'), sha256('n2m'));
});
