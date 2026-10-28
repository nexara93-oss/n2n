const express = require('express');
const multer = require('multer');
const fs = require('node:fs');
const path = require('node:path');
const { rateLimit } = require('express-rate-limit');
const { one, query } = require('../db');
const { randomId, encryptBuffer } = require('../crypto');
const {
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  publicUser,
  authRequired
} = require('../auth');
const { validateRegistration, validateLogin, ApiError, asString } = require('../validation');
const { SESSION_COOKIE, MAX_AVATAR_BYTES, UPLOAD_DIR, AVATAR_DIR } = require('../config');
const { isOnline, broadcastUserUpdated } = require('../realtime');
const { detectImageMime } = require('../images');

const router = express.Router();

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AVATAR_BYTES, files: 1 }
});

function removeStoredAvatar(relativePath) {
  if (!relativePath) return;
  const root = path.resolve(UPLOAD_DIR);
  const target = path.resolve(UPLOAD_DIR, relativePath);
  if (target === root || !target.startsWith(`${root}${path.sep}`)) return;
  fs.promises.unlink(target).catch(() => {});
}

async function respondWithUser(req, res, status = 200) {
  const user = await one('SELECT * FROM users WHERE id = ?', [req.user.id]);
  const payload = { ...publicUser(user), online: isOnline(user.id) };
  res.status(status).json({ user: payload });
  await broadcastUserUpdated(payload);
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 25,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'rate_limit', message: 'Too many attempts. Please wait a moment.' } }
});

router.post('/register', authLimiter, async (req, res) => {
  const data = validateRegistration(req.body || {});
  const existing = await one('SELECT id FROM users WHERE username = ? LIMIT 1', [data.username]);
  if (existing) throw new ApiError(409, 'Username is already taken', 'username_taken');

  const id = randomId();
  const colors = ['#00a884', '#e67e22', '#6a5acd', '#2980b9', '#c0392b', '#16a085', '#8e44ad'];
  const color = colors[Math.floor(Math.random() * colors.length)];
  const hash = await hashPassword(data.password);
  await query(
    `INSERT INTO users (id, username, display_name, password_hash, avatar_color)
     VALUES (?, ?, ?, ?, ?)`,
    [id, data.username, data.displayName, hash, color]
  );
  const user = await one('SELECT * FROM users WHERE id = ?', [id]);
  await createSession(id, req, res);
  res.status(201).json({ user: { ...publicUser(user), online: true } });
});

router.post('/login', authLimiter, async (req, res) => {
  const data = validateLogin(req.body || {});
  const user = await one('SELECT * FROM users WHERE username = ? LIMIT 1', [data.username]);
  if (!user) throw new ApiError(401, 'Incorrect username or password', 'invalid_credentials');
  const ok = await verifyPassword(data.password, user.password_hash);
  if (!ok) throw new ApiError(401, 'Incorrect username or password', 'invalid_credentials');
  await createSession(user.id, req, res);
  res.json({ user: { ...publicUser(user), online: true } });
});

router.post('/logout', async (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE];
  await destroySession(token);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ ok: true });
});

router.get('/me', authRequired, async (req, res) => {
  res.json({ user: { ...publicUser(req.user), online: isOnline(req.user.id) } });
});

router.patch('/me', authRequired, async (req, res) => {
  const body = req.body || {};
  const displayName = body.displayName === undefined ? undefined : asString(body.displayName, 60);
  const about = body.about === undefined ? undefined : asString(body.about, 160);
  const avatarColor = body.avatarColor === undefined ? undefined : String(body.avatarColor);
  if (displayName !== undefined && (displayName.length < 2 || displayName.length > 60)) {
    throw new ApiError(400, 'Display name must be between 2 and 60 characters', 'invalid_display_name');
  }
  if (avatarColor !== undefined && !/^#[0-9a-f]{6}$/i.test(avatarColor)) {
    throw new ApiError(400, 'Invalid color', 'invalid_color');
  }
  const sets = [];
  const values = [];
  if (displayName !== undefined) { sets.push('display_name = ?'); values.push(displayName); }
  if (about !== undefined) { sets.push('about = ?'); values.push(about); }
  if (avatarColor !== undefined) { sets.push('avatar_color = ?'); values.push(avatarColor); }
  if (sets.length) {
    values.push(req.user.id);
    await query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, values);
  }
  await respondWithUser(req, res);
});

router.post('/me/avatar', authRequired, avatarUpload.single('avatar'), async (req, res) => {
  const file = req.file;
  if (!file?.buffer?.length) {
    throw new ApiError(400, 'Choose a photo first', 'missing_avatar');
  }
  const mime = detectImageMime(file.buffer);
  if (!mime) {
    throw new ApiError(415, 'Unsupported image format. Use JPG, PNG, WebP, or GIF.', 'invalid_avatar_type');
  }

  const filename = `${req.user.id}-${Date.now()}-${randomId()}.bin`;
  const relativePath = `avatars/${filename}`;
  await fs.promises.writeFile(path.join(AVATAR_DIR, filename), encryptBuffer(file.buffer));

  try {
    await query(
      `UPDATE users
       SET avatar_path = ?, avatar_mime = ?, avatar_version = avatar_version + 1
       WHERE id = ?`,
      [relativePath, mime, req.user.id]
    );
  } catch (error) {
    removeStoredAvatar(relativePath);
    throw error;
  }

  if (req.user.avatar_path && req.user.avatar_path !== relativePath) {
    removeStoredAvatar(req.user.avatar_path);
  }
  await respondWithUser(req, res, 201);
});

router.delete('/me/avatar', authRequired, async (req, res) => {
  if (!req.user.avatar_path) {
    await respondWithUser(req, res);
    return;
  }
  await query(
    `UPDATE users
     SET avatar_path = NULL, avatar_mime = NULL, avatar_version = avatar_version + 1
     WHERE id = ?`,
    [req.user.id]
  );
  removeStoredAvatar(req.user.avatar_path);
  await respondWithUser(req, res);
});

module.exports = router;
