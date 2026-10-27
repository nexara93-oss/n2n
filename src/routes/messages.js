const express = require('express');
const { authRequired } = require('../auth');
const { deleteMessage, toggleReaction, getAttachment } = require('../services/messages');

const router = express.Router();
router.use(authRequired);

const INLINE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'audio/aac',
  'audio/flac',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/opus',
  'audio/wav',
  'audio/webm',
  'audio/x-wav',
  'video/mp4',
  'video/ogg',
  'video/quicktime',
  'video/webm'
]);

function safeMime(value) {
  const mime = String(value || '').split(';')[0].trim().toLowerCase();
  return /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(mime)
    ? mime
    : 'application/octet-stream';
}

function encodeFilename(name) {
  return encodeURIComponent(String(name || 'file'))
    .replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
}

function contentDisposition(type, name) {
  const clean = String(name || 'file').replace(/[\x00-\x1f\x7f"]/g, '_').slice(0, 180) || 'file';
  return `${type}; filename="n2n-file"; filename*=UTF-8''${encodeFilename(clean)}`;
}

router.delete('/:id', async (req, res) => {
  res.json(await deleteMessage(req.params.id, req.user.id));
});

router.post('/:id/reactions', async (req, res) => {
  res.json(await toggleReaction(req.params.id, req.user.id, req.body?.emoji));
});

router.get('/:id/attachment', async (req, res) => {
  const file = await getAttachment(req.params.id, req.user.id);
  const mime = safeMime(file.mime);
  const inline = !req.query.download && INLINE_MIME_TYPES.has(mime);
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Length', String(file.size));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Content-Disposition', contentDisposition(inline ? 'inline' : 'attachment', file.name));
  res.end(file.buffer);
});

module.exports = router;
