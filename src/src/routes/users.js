const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { authRequired } = require('../auth');
const { searchUsers, listAllUsers, findUserById, presenceUser } = require('../services/users');
const { ApiError } = require('../validation');
const { UPLOAD_DIR } = require('../config');
const { decryptBuffer } = require('../crypto');

const router = express.Router();
router.use(authRequired);

const AVATAR_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

router.get('/', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const users = q ? await searchUsers(q, req.user.id) : await listAllUsers(req.user.id);
  res.json({ users });
});

router.get('/:id/avatar', async (req, res) => {
  const user = await findUserById(req.params.id);
  if (!user?.avatar_path) throw new ApiError(404, 'الصورة غير موجودة', 'not_found');
  const root = path.resolve(UPLOAD_DIR);
  const filePath = path.resolve(UPLOAD_DIR, user.avatar_path);
  if (!filePath.startsWith(`${root}${path.sep}`)) {
    throw new ApiError(404, 'الصورة غير موجودة', 'not_found');
  }
  let encrypted;
  try {
    encrypted = await fs.promises.readFile(filePath);
  } catch {
    throw new ApiError(404, 'الصورة غير موجودة', 'not_found');
  }
  const mime = AVATAR_MIME_TYPES.has(user.avatar_mime) ? user.avatar_mime : 'image/jpeg';
  const buffer = decryptBuffer(encrypted);
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('Content-Disposition', 'inline; filename="avatar"');
  res.end(buffer);
});

router.get('/:id', async (req, res) => {
  const user = await findUserById(req.params.id);
  if (!user) throw new ApiError(404, 'المستخدم غير موجود', 'not_found');
  res.json({ user: presenceUser(user) });
});

module.exports = router;
