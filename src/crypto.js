const crypto = require('node:crypto');
const { MESSAGE_KEY } = require('./config');

const ALGO = 'aes-256-gcm';

function encryptText(text) {
  if (text === null || text === undefined || text === '') {
    return { enc: null, iv: null, tag: null };
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, MESSAGE_KEY, iv);
  const enc = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return {
    enc: enc.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64')
  };
}

function decryptText(enc, iv, tag) {
  if (!enc || !iv || !tag) return '';
  try {
    const decipher = crypto.createDecipheriv(ALGO, MESSAGE_KEY, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(enc, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

// File format: [12-byte IV][16-byte GCM tag][ciphertext]
function encryptBuffer(buffer) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, MESSAGE_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

function decryptBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 29) {
    throw new Error('Invalid encrypted payload');
  }
  const iv = buffer.subarray(0, 12);
  const tag = buffer.subarray(12, 28);
  const encrypted = buffer.subarray(28);
  const decipher = crypto.createDecipheriv(ALGO, MESSAGE_KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

function randomId() {
  return crypto.randomUUID();
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

module.exports = {
  encryptText,
  decryptText,
  encryptBuffer,
  decryptBuffer,
  randomId,
  randomToken,
  sha256
};
