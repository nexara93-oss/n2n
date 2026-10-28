class ApiError extends Error {
  constructor(status, message, code = 'error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function asString(value, max = 1000) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function username(value) {
  return asString(value, 24).toLowerCase();
}

function displayName(value) {
  return asString(value, 60);
}

function password(value) {
  return typeof value === 'string' ? value : '';
}

function validateRegistration(body) {
  const u = username(body.username);
  const name = displayName(body.displayName || body.display_name);
  const pass = password(body.password);

  if (!/^[a-z0-9_]{3,24}$/.test(u)) {
    throw new ApiError(400, 'Username must be 3-24 characters using English letters, numbers, or _', 'invalid_username');
  }
  if (name.length < 2 || name.length > 60) {
    throw new ApiError(400, 'Display name must be between 2 and 60 characters', 'invalid_display_name');
  }
  if (pass.length < 8 || pass.length > 128) {
    throw new ApiError(400, 'Password must be at least 8 characters', 'invalid_password');
  }
  return { username: u, displayName: name, password: pass };
}

function validateLogin(body) {
  const u = username(body.username);
  const pass = password(body.password);
  if (!u || !pass) throw new ApiError(400, 'Enter your username and password', 'missing_credentials');
  return { username: u, password: pass };
}

function messageText(value) {
  return asString(value, 4000);
}

function positiveInt(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.floor(n), max);
}

function parseSeq(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.floor(n), Number.MAX_SAFE_INTEGER);
}

function sanitizeFileName(name) {
  const base = String(name || 'file')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
  return base || 'file';
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

module.exports = {
  ApiError,
  asString,
  validateRegistration,
  validateLogin,
  messageText,
  positiveInt,
  parseSeq,
  sanitizeFileName,
  escapeLike
};
