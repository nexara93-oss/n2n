const bcrypt = require('bcryptjs');
const { query, one } = require('./db');
const { randomId, randomToken, sha256 } = require('./crypto');
const {
  BCRYPT_ROUNDS,
  SESSION_COOKIE,
  SESSION_DAYS,
  COOKIE_SECURE
} = require('./config');
const { ApiError } = require('./validation');

const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

async function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

function cookieOptions(expires) {
  return {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    expires
  };
}

async function createSession(userId, req, res) {
  const token = randomToken(32);
  const id = randomId();
  const expires = new Date(Date.now() + SESSION_MS);
  await query(
    `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      id,
      userId,
      sha256(token),
      String(req.get('user-agent') || '').slice(0, 255),
      String(req.ip || '').slice(0, 45),
      expires
    ]
  );
  res.cookie(SESSION_COOKIE, token, cookieOptions(expires));
  return { id, token, expires };
}

async function getSessionUser(token) {
  if (!token || typeof token !== 'string') return null;
  const row = await one(
    `SELECT s.id AS session_id, s.expires_at, u.*
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP(3)
     LIMIT 1`,
    [sha256(token)]
  );
  return row || null;
}

async function authRequired(req, res, next) {
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    const row = await getSessionUser(token);
    if (!row) {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      throw new ApiError(401, 'Session expired. Please sign in again.', 'unauthorized');
    }
    req.user = row;
    req.sessionId = row.session_id;
    req.sessionToken = token;
    next();
  } catch (error) {
    next(error);
  }
}

async function destroySession(token) {
  if (!token) return;
  await query('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
}

async function destroyAllSessions(userId) {
  await query('DELETE FROM sessions WHERE user_id = ?', [userId]);
}

function avatarUrlFor(row) {
  if (!row?.avatar_path || !row.id) return null;
  const version = Number(row.avatar_version || 0);
  return `/api/users/${row.id}/avatar?v=${version}`;
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    avatarUrl: avatarUrlFor(row),
    about: row.about,
    lastSeen: row.last_seen || null,
    createdAt: row.created_at || null
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  createSession,
  getSessionUser,
  authRequired,
  destroySession,
  destroyAllSessions,
  publicUser,
  avatarUrlFor,
  SESSION_COOKIE
};
