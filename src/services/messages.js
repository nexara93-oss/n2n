const fs = require('node:fs');
const path = require('node:path');
const { query, one } = require('../db');
const { randomId, encryptText, decryptText, encryptBuffer, decryptBuffer } = require('../crypto');
const { UPLOAD_DIR } = require('../config');
const { requireMembership, getMembership } = require('./conversations');
const { isOnline, emitToConversation } = require('../realtime');
const { avatarUrlFor } = require('../auth');
const { ApiError, messageText, positiveInt, parseSeq } = require('../validation');

function senderOf(row) {
  return {
    id: row.sender_id,
    username: row.username,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    avatarUrl: avatarUrlFor({
      id: row.sender_id,
      avatar_path: row.avatar_path,
      avatar_version: row.avatar_version
    }),
    about: row.about || ''
  };
}

function normalizeMime(value) {
  const mime = String(value || '').split(';')[0].trim().toLowerCase();
  return /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(mime)
    ? mime
    : 'application/octet-stream';
}

function typeForMime(mime) {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  return 'file';
}

function normalizeFilename(value) {
  const raw = String(value || 'file').replace(/["\r\n]/g, '_').slice(0, 255);
  if (!/[\u00c0-\u00ff]/.test(raw)) return raw;
  const decoded = Buffer.from(raw, 'latin1').toString('utf8');
  return decoded.includes('\ufffd') ? raw : decoded;
}

function serializeMessage(row, { currentUserId, receipts = [], reactions = [] }) {
  const deleted = Boolean(row.deleted_at);
  const attachment = row.attachment_path
    ? {
        url: `/api/messages/${row.id}/attachment`,
        name: row.attachment_name || 'file',
        mime: row.attachment_mime || 'application/octet-stream',
        size: Number(row.attachment_size || 0),
        duration: row.attachment_duration ? Number(row.attachment_duration) : null,
        downloadUrl: `/api/messages/${row.id}/attachment?download=1`
      }
    : null;
  return {
    id: row.id,
    seq: Number(row.seq),
    clientId: row.client_id || null,
    conversationId: row.conversation_id,
    sender: senderOf(row),
    type: row.type,
    text: deleted ? null : decryptText(row.body_enc, row.body_iv, row.body_tag),
    attachment: deleted ? null : attachment,
    createdAt: row.created_at,
    editedAt: row.edited_at || null,
    deletedAt: row.deleted_at || null,
    deleted: deleted,
    canDelete: !deleted && (row.sender_id === currentUserId || row.my_role === 'owner' || row.my_role === 'admin'),
    receipts: receipts.map((receipt) => ({
      userId: receipt.user_id,
      deliveredAt: receipt.delivered_at || null,
      readAt: receipt.read_at || null
    })),
    reactions
  };
}

async function loadReceipts(messageIds) {
  if (!messageIds.length) return new Map();
  const placeholders = messageIds.map(() => '?').join(',');
  const rows = await query(
    `SELECT message_id, user_id, delivered_at, read_at
     FROM message_receipts WHERE message_id IN (${placeholders})`,
    messageIds
  );
  const byMessage = new Map();
  for (const row of rows) {
    if (!byMessage.has(row.message_id)) byMessage.set(row.message_id, []);
    byMessage.get(row.message_id).push(row);
  }
  return byMessage;
}

async function loadReactions(messageIds, currentUserId) {
  if (!messageIds.length) return new Map();
  const placeholders = messageIds.map(() => '?').join(',');
  const rows = await query(
    `SELECT message_id, user_id, emoji FROM message_reactions WHERE message_id IN (${placeholders})`,
    messageIds
  );
  const byMessage = new Map();
  for (const row of rows) {
    if (!byMessage.has(row.message_id)) byMessage.set(row.message_id, []);
    byMessage.get(row.message_id).push(row);
  }
  const result = new Map();
  for (const [messageId, items] of byMessage) {
    const counts = new Map();
    for (const item of items) {
      if (!counts.has(item.emoji)) counts.set(item.emoji, { emoji: item.emoji, count: 0, me: false });
      const entry = counts.get(item.emoji);
      entry.count += 1;
      if (item.user_id === currentUserId) entry.me = true;
    }
    result.set(messageId, [...counts.values()]);
  }
  return result;
}

async function getMessages(conversationId, userId, { beforeSeq, limit } = {}) {
  await requireMembership(conversationId, userId);
  const pageSize = positiveInt(limit, 50, 100);
  const before = parseSeq(beforeSeq);
  const params = [conversationId];
  let where = 'm.conversation_id = ?';
  if (before > 0) {
    where += ' AND m.seq < ?';
    params.push(before);
  }
  params.push(pageSize + 1);

  const rows = await query(
    `SELECT m.*, u.username, u.display_name, u.avatar_color, u.avatar_path, u.avatar_version,
            u.about, cm.role AS my_role
     FROM messages m
     JOIN users u ON u.id = m.sender_id
     JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = ?
     WHERE ${where}
     ORDER BY m.seq DESC
     LIMIT ?`,
    [userId, ...params]
  );

  const hasMore = rows.length > pageSize;
  const page = hasMore ? rows.slice(0, pageSize) : rows;
  page.reverse();

  const ids = page.map((row) => row.id);
  const receipts = await loadReceipts(ids);
  const reactions = await loadReactions(ids, userId);

  if (ids.length) {
    const placeholders = ids.map(() => '?').join(',');
    await query(
      `UPDATE message_receipts
       SET delivered_at = COALESCE(delivered_at, UTC_TIMESTAMP(3))
       WHERE user_id = ? AND message_id IN (${placeholders}) AND delivered_at IS NULL`,
      [userId, ...ids]
    );
    for (const list of receipts.values()) {
      for (const receipt of list) {
        if (receipt.user_id === userId) receipt.delivered_at = receipt.delivered_at || new Date();
      }
    }
  }

  return {
    messages: page.map((row) =>
      serializeMessage(row, {
        currentUserId: userId,
        receipts: receipts.get(row.id) || [],
        reactions: reactions.get(row.id) || []
      })
    ),
    hasMore: Boolean(hasMore),
    oldestSeq: page.length ? Number(page[0].seq) : null
  };
}

async function loadSerializedMessage(messageId, userId) {
  const row = await one(
    `SELECT m.*, u.username, u.display_name, u.avatar_color, u.avatar_path, u.avatar_version,
            u.about, cm.role AS my_role
     FROM messages m
     JOIN users u ON u.id = m.sender_id
     JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = ?
     WHERE m.id = ?`,
    [userId, messageId]
  );
  if (!row) throw new ApiError(404, 'Message not found', 'not_found');
  const receipts = await loadReceipts([messageId]);
  const reactions = await loadReactions([messageId], userId);
  return serializeMessage(row, {
    currentUserId: userId,
    receipts: receipts.get(messageId) || [],
    reactions: reactions.get(messageId) || []
  });
}

async function createMessage({ conversationId, userId, text, file, clientId, sender, duration }) {
  const membership = await requireMembership(conversationId, userId);
  if (membership.restricted) {
    throw new ApiError(403, 'You cannot send messages in this group because you are restricted by an admin.', 'restricted');
  }
  const body = messageText(text);
  if (!body && !file) throw new ApiError(400, 'Write a message or attach a file', 'empty_message');

  const cleanClientId = clientId === undefined || clientId === null
    ? null
    : String(clientId).trim().slice(0, 64);
  if (cleanClientId && !/^[A-Za-z0-9_-]{8,64}$/.test(cleanClientId)) {
    throw new ApiError(400, 'Invalid message ID', 'invalid_client_id');
  }

  const membersPromise = query(
    'SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id <> ?',
    [conversationId, userId]
  );
  const attachmentPromise = (async () => {
    if (!file) return null;
    const raw = file.buffer || (await fs.promises.readFile(file.path));
    const encrypted = encryptBuffer(raw);
    const storedName = `${randomId()}.bin`;
    const storedPath = path.join(UPLOAD_DIR, storedName);
    await fs.promises.writeFile(storedPath, encrypted);
    if (file.path) await fs.promises.unlink(file.path).catch(() => {});
    return {
      path: storedName,
      mime: normalizeMime(file.mimetype),
      name: normalizeFilename(file.originalname),
      size: Number(file.size) || raw.length
    };
  })();

  const [membersResult, attachmentResult] = await Promise.allSettled([
    membersPromise,
    attachmentPromise
  ]);
  if (membersResult.status === 'rejected') {
    if (attachmentResult.status === 'fulfilled' && attachmentResult.value?.path) {
      await fs.promises
        .unlink(path.join(UPLOAD_DIR, attachmentResult.value.path))
        .catch(() => {});
    }
    throw membersResult.reason;
  }
  if (attachmentResult.status === 'rejected') throw attachmentResult.reason;
  const members = membersResult.value;
  const attachment = attachmentResult.value;

  const id = randomId();
  const enc = encryptText(body);
  const type = attachment ? typeForMime(attachment.mime) : 'text';
  const durationValue = Number(duration);
  const attachmentDuration =
    type === 'audio' && Number.isFinite(durationValue) && durationValue > 0
      ? Math.min(Math.round(durationValue), 6 * 60 * 60 * 1000)
      : null;
  const createdAt = new Date();

  let insert;
  try {
    insert = await query(
      `INSERT INTO messages
        (id, conversation_id, sender_id, client_id, type, body_enc, body_iv, body_tag,
         attachment_path, attachment_mime, attachment_name, attachment_size, attachment_duration)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, conversationId, userId, cleanClientId, type, enc.enc, enc.iv, enc.tag,
        attachment?.path || null, attachment?.mime || null,
        attachment?.name || null, attachment?.size || null, attachmentDuration]
    );
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY' && cleanClientId) {
      if (attachment?.path) {
        await fs.promises.unlink(path.join(UPLOAD_DIR, attachment.path)).catch(() => {});
      }
      const existing = await one(
        'SELECT id FROM messages WHERE conversation_id = ? AND client_id = ? LIMIT 1',
        [conversationId, cleanClientId]
      );
      if (existing) return loadSerializedMessage(existing.id, userId);
    }
    throw error;
  }
  const seq = Number(insert.insertId);

  const receiptRows = members.map((member) => ({
    userId: member.user_id,
    online: isOnline(member.user_id)
  }));
  const writes = [
    query('UPDATE conversations SET last_message_at = UTC_TIMESTAMP(3) WHERE id = ?', [
      conversationId
    ]),
    query(
      'UPDATE conversation_members SET last_read_seq = GREATEST(last_read_seq, ?) WHERE conversation_id = ? AND user_id = ?',
      [seq, conversationId, userId]
    )
  ];
  if (receiptRows.length) {
    const values = receiptRows.flatMap((receipt) => [
      id,
      receipt.userId,
      receipt.online ? createdAt : null
    ]);
    writes.push(
      query(
        `INSERT INTO message_receipts (message_id, user_id, delivered_at)
         VALUES ${receiptRows.map(() => '(?, ?, ?)').join(', ')}`,
        values
      )
    );
  }
  await Promise.all(writes);

  let senderInfo = sender;
  if (!senderInfo) {
    senderInfo = await one(
      'SELECT id, username, display_name, avatar_color, avatar_path, avatar_version, about FROM users WHERE id = ?',
      [userId]
    );
  }
  const message = {
    id,
    seq,
    clientId: cleanClientId,
    conversationId,
    sender: {
      id: userId,
      username: senderInfo?.username || '',
      displayName: senderInfo?.display_name || senderInfo?.displayName || '',
      avatarColor: senderInfo?.avatar_color || senderInfo?.avatarColor || '#00a884',
      avatarUrl: senderInfo?.avatarUrl || avatarUrlFor({
        id: userId,
        avatar_path: senderInfo?.avatar_path,
        avatar_version: senderInfo?.avatar_version
      }),
      about: senderInfo?.about || ''
    },
    type,
    text: body,
    attachment: attachment
      ? {
          url: `/api/messages/${id}/attachment`,
          name: attachment.name,
          mime: attachment.mime,
          size: attachment.size,
          duration: attachmentDuration,
          downloadUrl: `/api/messages/${id}/attachment?download=1`
        }
      : null,
    createdAt: createdAt.toISOString(),
    editedAt: null,
    deletedAt: null,
    deleted: false,
    canDelete: true,
    receipts: receiptRows.map((receipt) => ({
      userId: receipt.userId,
      deliveredAt: receipt.online ? createdAt.toISOString() : null,
      readAt: null
    })),
    reactions: []
  };

  emitToConversation(conversationId, 'message:new', message);
  return message;
}

async function markRead(conversationId, userId, seqValue) {
  await requireMembership(conversationId, userId);
  const maxRow = await one(
    'SELECT MAX(seq) AS max_seq FROM messages WHERE conversation_id = ?',
    [conversationId]
  );
  const maxSeq = Number(maxRow?.max_seq || 0);
  const seq = Math.min(parseSeq(seqValue) || maxSeq, maxSeq);
  if (seq <= 0) return { seq: 0 };

  await query(
    `UPDATE conversation_members
     SET last_read_seq = GREATEST(last_read_seq, ?)
     WHERE conversation_id = ? AND user_id = ?`,
    [seq, conversationId, userId]
  );
  await query(
    `UPDATE message_receipts mr
     JOIN messages m ON m.id = mr.message_id
     SET mr.read_at = COALESCE(mr.read_at, UTC_TIMESTAMP(3)),
         mr.delivered_at = COALESCE(mr.delivered_at, UTC_TIMESTAMP(3))
     WHERE m.conversation_id = ? AND m.seq <= ? AND mr.user_id = ? AND m.sender_id <> ?`,
    [conversationId, seq, userId, userId]
  );

  emitToConversation(conversationId, 'conversation:read', {
    conversationId,
    userId,
    seq
  });
  return { seq };
}

async function markDelivered(conversationId, userId) {
  await requireMembership(conversationId, userId);
  await query(
    `UPDATE message_receipts mr
     JOIN messages m ON m.id = mr.message_id
     SET mr.delivered_at = COALESCE(mr.delivered_at, UTC_TIMESTAMP(3))
     WHERE m.conversation_id = ? AND mr.user_id = ? AND mr.delivered_at IS NULL`,
    [conversationId, userId]
  );
  return { ok: true };
}

async function deleteMessage(messageId, userId) {
  const row = await one(
    `SELECT m.*, cm.role AS my_role
     FROM messages m
     JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = ?
     WHERE m.id = ? LIMIT 1`,
    [userId, messageId]
  );
  if (!row) throw new ApiError(404, 'Message not found', 'not_found');
  if (row.deleted_at) return { deleted: true };
  if (row.sender_id !== userId && !['owner', 'admin'].includes(row.my_role)) {
    throw new ApiError(403, 'You do not have permission to delete this message', 'forbidden');
  }

  if (row.attachment_path) {
    await fs.promises.unlink(path.join(UPLOAD_DIR, row.attachment_path)).catch(() => {});
  }
  await query('DELETE FROM message_reactions WHERE message_id = ?', [messageId]);
  await query(
    `UPDATE messages
     SET deleted_at = UTC_TIMESTAMP(3), body_enc = NULL, body_iv = NULL, body_tag = NULL,
         attachment_path = NULL, attachment_mime = NULL, attachment_name = NULL, attachment_size = NULL
     WHERE id = ?`,
    [messageId]
  );
  emitToConversation(row.conversation_id, 'message:deleted', {
    conversationId: row.conversation_id,
    messageId,
    reactions: [],
    deletedAt: new Date().toISOString()
  });
  return { deleted: true };
}

async function toggleReaction(messageId, userId, emoji) {
  const clean = String(emoji || '').trim().slice(0, 16);
  if (!clean) throw new ApiError(400, 'Invalid emoji', 'invalid_emoji');
  const row = await one(
    `SELECT m.conversation_id, cm.restricted
     FROM messages m
     JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = ?
     WHERE m.id = ? AND m.deleted_at IS NULL LIMIT 1`,
    [userId, messageId]
  );
  if (!row) throw new ApiError(404, 'Message not found', 'not_found');
  if (row.restricted) {
    throw new ApiError(403, 'You cannot react to messages because you are restricted in this group.', 'restricted');
  }
  const existing = await one(
    'SELECT 1 AS found FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?',
    [messageId, userId, clean]
  );
  if (existing) {
    await query('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?', [
      messageId,
      userId,
      clean
    ]);
  } else {
    await query(
      'INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)',
      [messageId, userId, clean]
    );
  }
  const reactions = await loadReactions([messageId], userId);
  emitToConversation(row.conversation_id, 'message:reaction', {
    conversationId: row.conversation_id,
    messageId,
    reactions: reactions.get(messageId) || []
  });
  return { reactions: reactions.get(messageId) || [] };
}

async function getAttachment(messageId, userId) {
  const row = await one(
    `SELECT m.*, cm.role AS my_role
     FROM messages m
     JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = ?
     WHERE m.id = ? AND m.deleted_at IS NULL LIMIT 1`,
    [userId, messageId]
  );
  if (!row || !row.attachment_path) throw new ApiError(404, 'Attachment not found', 'not_found');
  const filePath = path.join(UPLOAD_DIR, row.attachment_path);
  let encrypted;
  try {
    encrypted = await fs.promises.readFile(filePath);
  } catch {
    throw new ApiError(404, 'File not found', 'not_found');
  }
  const buffer = decryptBuffer(encrypted);
  return {
    buffer,
    mime: row.attachment_mime || 'application/octet-stream',
    name: row.attachment_name || 'file',
    size: buffer.length
  };
}

async function getMessageRole(messageId, userId) {
  return one(
    `SELECT m.conversation_id, cm.role
     FROM messages m JOIN conversation_members cm ON cm.conversation_id = m.conversation_id
     WHERE m.id = ? AND cm.user_id = ? LIMIT 1`,
    [messageId, userId]
  );
}

module.exports = {
  getMessages,
  createMessage,
  markRead,
  markDelivered,
  deleteMessage,
  toggleReaction,
  getAttachment,
  getMessageRole,
  serializeMessage
};
