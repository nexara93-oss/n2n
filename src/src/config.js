const path = require('node:path');
const crypto = require('node:crypto');
const fs = require('node:fs');
const dotenv = require('dotenv');

const ROOT = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(ROOT, '.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '::';
const APP_ORIGIN = (process.env.APP_ORIGIN || `http://localhost:${PORT}`).replace(/\/$/, '');
const SESSION_SECRET = process.env.SESSION_SECRET || 'n2n-development-session-secret-change-me';
const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_BYTES || 10 * 1024 * 1024);
const MAX_AVATAR_BYTES = Math.min(
  Number(process.env.MAX_AVATAR_BYTES || 8 * 1024 * 1024),
  MAX_UPLOAD_BYTES
);
const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(ROOT, process.env.UPLOAD_DIR)
  : path.join(ROOT, 'data', 'uploads');
const AVATAR_DIR = path.join(UPLOAD_DIR, 'avatars');
const GROUP_AVATAR_DIR = path.join(AVATAR_DIR, 'groups');

const TLS_CERT = process.env.TLS_CERT ? path.resolve(ROOT, process.env.TLS_CERT) : '';
const TLS_KEY = process.env.TLS_KEY ? path.resolve(ROOT, process.env.TLS_KEY) : '';
const TLS_PFX = process.env.TLS_PFX ? path.resolve(ROOT, process.env.TLS_PFX) : '';
const TLS_PFX_PASSPHRASE = process.env.TLS_PFX_PASSPHRASE || '';
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 0);
const TLS_ENABLED = Boolean((TLS_CERT && TLS_KEY) || TLS_PFX);

if (Boolean(TLS_CERT) !== Boolean(TLS_KEY)) {
  throw new Error('TLS_CERT and TLS_KEY must be configured together.');
}


let messageKey = process.env.MESSAGE_ENCRYPTION_KEY || '';
if (!/^[0-9a-f]{64}$/i.test(messageKey)) {
  if (IS_PROD) {
    throw new Error('MESSAGE_ENCRYPTION_KEY must be a 64-character hex string in production.');
  }
  messageKey = crypto.createHash('sha256').update(`dev:${SESSION_SECRET}`).digest('hex');
}

const weakSecrets = [
  'change-me',
  'replace-with-a-long-random-string',
  'n2n-development-session-secret-change-me'
];
if (
  IS_PROD &&
  (SESSION_SECRET.length < 32 || weakSecrets.some((value) => SESSION_SECRET.includes(value)))
) {
  throw new Error('SESSION_SECRET must be set to a strong random value in production.');
}

const COOKIE_SECURE =
  process.env.COOKIE_SECURE === '1' ||
  (process.env.COOKIE_SECURE !== '0' && (APP_ORIGIN.startsWith('https://') || TLS_ENABLED));

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(AVATAR_DIR, { recursive: true });
fs.mkdirSync(GROUP_AVATAR_DIR, { recursive: true });

module.exports = {
  ROOT,
  NODE_ENV,
  IS_PROD,
  PORT,
  HOST,
  APP_ORIGIN,
  SESSION_SECRET,
  COOKIE_SECURE,
  SESSION_COOKIE: 'n2n_session',
  SESSION_DAYS: 30,
  BCRYPT_ROUNDS: IS_PROD ? 12 : 10,
  MESSAGE_KEY: Buffer.from(messageKey, 'hex'),
  MAX_UPLOAD_BYTES,
  MAX_AVATAR_BYTES,
  UPLOAD_DIR,
  AVATAR_DIR,
  GROUP_AVATAR_DIR,
  TLS_ENABLED,
  TLS_CERT,
  TLS_KEY,
  TLS_PFX,
  TLS_PFX_PASSPHRASE,
  HTTPS_PORT,
  TRUST_PROXY: process.env.TRUST_PROXY === '1',
  DB: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'n2n_chat'
  }
};
