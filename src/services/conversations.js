const fs = require('node:fs');
const path = require('node:path');
const { query, one, withTransaction } = require('../db');
const { randomId } = require('../crypto');
const { encryptText, encryptBuffer, decryptBuffer } = require('../crypto');
const {
  isOnline,
  joinUserToConversation,
  removeUserFromConversation,
  emitToConversation,
  emitToUser
} = require('../realtime');
const { avatarUrlFor } = require('../auth');
const { UPLOAD_DIR, GROUP_AVATAR_DIR } = require('../config');
const { IMAGE_MIME_TYPES, detectImageMime } = require('../images');
const { ApiError } = require('../validation');

function conversationAvatarUrlFor(row) {
  if (!row?.avatar_path || !row.id) return null;
  const version = Number(row.avatar_version || 0);
  return `/api/conversations/${row.id}/avatar?v=${version}`;
}

function removeStoredFile(relativePath) {
  if (!relativePath) return;
  const root = path.resolve(UPLOAD_DIR);
  const target = path.resolve(UPLOAD_DIR, relativePath);
  if (target === root || !target.startsWith(`${root}${path.sep}`)) return;
  fs.promises.unlink(target).catch(() => {});
}

function memberUser(row) {
  const userId = row.user_id || row.id;
  return {
    id: userId,
    username: row.username,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    avatarUrl: avatarUrlFor({
      id: userId,
      avatar_path: row.avatar_path,
      avatar_version: row.avatar_version
    }),
    about: row.about,
    role: row.role,
    restricted: Boolean(row.restricted),
    joinedAt: row.joined_at || null,
    online: isOnline(userId),
    lastSeen: row.last_seen || null
  };
}

async function getConversation(conversationId) {
  return one('SELECT * FROM conversations WHERE id = ? LIMIT 1', [conversationId]);
}

async function getMembership(conversationId, userId) {
  return one(
    'SELECT * FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1',
    [conversationId, userId]
  );
}

async function requireMembership(conversationId, userId) {
  const member = await getMembership(conversationId, userId);
  if (!member) throw new ApiError(403, 'You do not have access to this conversation', 'forbidden');
  return member;
}

function canManageMember(actorRole, targetRole) {
  if (!['owner', 'admin'].includes(actorRole)) return false;
  if (targetRole === 'owner') return false;
  if (actorRole === 'admin') return targetRole === 'member';
  return true;
}

async function requireGroupManager(conversationId, userId) {
  const conversation = await getConversation(conversationId);
  if (!conversation || conversation.type !== 'group') {
    throw new ApiError(404, 'Group not found', 'not_found');
  }
  const actor = await requireMembership(conversationId, userId);
  if (!['owner', 'admin'].includes(actor.role)) {
    throw new ApiError(403, 'Owner or admin permission required', 'forbidden');
  }
  if (actor.restricted) {
    throw new ApiError(403, 'You cannot manage the group because you are restricted.', 'restricted');
  }
  return { conversation, actor };
}

async function getMemberTarget(conversationId, targetId) {
  const row = await one(
    `SELECT cm.role, cm.restricted, cm.joined_at,
            u.id, u.username, u.display_name, u.avatar_color, u.avatar_path,
            u.avatar_version, u.about, u.last_seen
     FROM conversation_members cm
     JOIN users u ON u.id = cm.user_id
     WHERE cm.conversation_id = ? AND cm.user_id = ? LIMIT 1`,
    [conversationId, targetId]
  );
  if (!row) throw new ApiError(404, 'Member not found in the group', 'not_found');
  return row;
}

async function getBannedMembers(conversationId) {
  const rows = await query(
    `SELECT cb.user_id, cb.created_at, u.username, u.display_name, u.avatar_color,
            u.avatar_path, u.avatar_version, u.about
     FROM conversation_bans cb
     JOIN users u ON u.id = cb.user_id
     WHERE cb.conversation_id = ?
     ORDER BY cb.created_at ASC`,
    [conversationId]
  );
  return rows.map((row) => ({
    id: row.user_id,
    username: row.username,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    avatarUrl: avatarUrlFor({
      id: row.user_id,
      avatar_path: row.avatar_path,
      avatar_version: row.avatar_version
    }),
    about: row.about,
    bannedAt: row.created_at
  }));
}

async function getMembers(conversationId) {
  const rows = await query(
    `SELECT cm.user_id, cm.role, cm.joined_at, cm.last_read_seq, cm.muted, cm.restricted,
            u.username, u.display_name, u.avatar_color, u.avatar_path, u.avatar_version,
            u.about, u.last_seen
     FROM conversation_members cm
     JOIN users u ON u.id = cm.user_id
     WHERE cm.conversation_id = ?
     ORDER BY FIELD(cm.role, 'owner', 'admin', 'member'), cm.joined_at ASC`,
    [conversationId]
  );
  return rows.map(memberUser);
}

async function getUnreadCounts(userId) {
  const rows = await query(
    `SELECT m.conversation_id, COUNT(*) AS unread
     FROM messages m
     JOIN conversation_members cm
       ON cm.conversation_id = m.conversation_id AND cm.user_id = ?
     WHERE m.seq > cm.last_read_seq
       AND m.sender_id <> ?
       AND m.deleted_at IS NULL
     GROUP BY m.conversation_id`,
    [userId, userId]
  );
  return new Map(rows.map((row) => [row.conversation_id, Number(row.unread)]));
}

const MEDIA_LABELS = {
  image: 'Photo',
  audio: 'Voice message',
  video: 'Video',
  file: 'File'
};

function lastMessagePreview(row) {
  if (!row.last_id) return null;
  if (row.last_deleted_at) {
    return {
      id: row.last_id,
      type: 'deleted',
      text: 'Message deleted',
      duration: null,
      createdAt: row.last_created_at,
      senderId: row.last_sender_id,
      senderName: row.last_sender_name || null
    };
  }
  let text = '';
  if (row.last_body_enc) {
    try {
      text = require('../crypto').decryptText(row.last_body_enc, row.last_body_iv, row.last_body_tag);
    } catch {
      text = '';
    }
  }
  if (!text) text = MEDIA_LABELS[row.last_type] || '';
  return {
    id: row.last_id,
    type: row.last_type,
    text,
    duration: row.last_duration ? Number(row.last_duration) : null,
    createdAt: row.last_created_at,
    senderId: row.last_sender_id,
    senderName: row.last_sender_name || null
  };
}

async function listConversations(userId) {
  const rows = await query(
    `SELECT c.*, cm.role AS my_role, cm.last_read_seq, cm.muted, cm.restricted AS my_restricted,
            lm.id AS last_id, lm.type AS last_type, lm.body_enc AS last_body_enc,
            lm.body_iv AS last_body_iv, lm.body_tag AS last_body_tag,
            lm.created_at AS last_created_at, lm.sender_id AS last_sender_id,
            lm.attachment_duration AS last_duration,
            lm.deleted_at AS last_deleted_at, lu.display_name AS last_sender_name
     FROM conversations c
     JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = ?
     LEFT JOIN messages lm ON lm.seq = (
       SELECT MAX(m2.seq) FROM messages m2 WHERE m2.conversation_id = c.id
     )
     LEFT JOIN users lu ON lu.id = lm.sender_id
     ORDER BY COALESCE(lm.created_at, c.created_at) DESC
     LIMIT 100`,
    [userId]
  );

  if (!rows.length) return [];

  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(',');
  const memberRows = await query(
    `SELECT cm.conversation_id, cm.user_id, cm.role, cm.restricted, u.username, u.display_name,
            u.avatar_color, u.avatar_path, u.avatar_version, u.about, u.last_seen
     FROM conversation_members cm
     JOIN users u ON u.id = cm.user_id
     WHERE cm.conversation_id IN (${placeholders})
     ORDER BY cm.joined_at ASC`,
    ids
  );
  const membersByConversation = new Map();
  for (const row of memberRows) {
    if (!membersByConversation.has(row.conversation_id)) membersByConversation.set(row.conversation_id, []);
    membersByConversation.get(row.conversation_id).push(row);
  }
  const unread = await getUnreadCounts(userId);

  return rows.map((row) => {
    const members = membersByConversation.get(row.id) || [];
    const other = members.find((m) => m.user_id !== userId) || null;
    const isGroup = row.type === 'group';
    return {
      id: row.id,
      type: row.type,
      title: isGroup ? row.name || 'Group' : other?.display_name || 'Conversation',
      username: isGroup ? null : other?.username || null,
      otherUserId: isGroup ? null : other?.user_id || null,
      avatarColor: isGroup ? row.avatar_color || '#6a5acd' : other?.avatar_color || '#00a884',
      avatarUrl: isGroup
        ? conversationAvatarUrlFor(row)
        : avatarUrlFor({
            id: other?.user_id,
            avatar_path: other?.avatar_path,
            avatar_version: other?.avatar_version
          }),
      isGroup,
      online: isGroup ? false : Boolean(other && isOnline(other.user_id)),
      lastSeen: isGroup ? null : other?.last_seen || null,
      memberCount: isGroup ? members.length : 2,
      myRole: row.my_role,
      myRestricted: isGroup ? Boolean(row.my_restricted) : false,
      unread: unread.get(row.id) || 0,
      lastMessage: lastMessagePreview(row),
      lastMessageAt: row.last_created_at || row.created_at
    };
  });
}

async function getConversationDetails(conversationId, userId) {
  const conversation = await getConversation(conversationId);
  if (!conversation) throw new ApiError(404, 'Conversation not found', 'not_found');
  const membership = await requireMembership(conversationId, userId);
  const members = await getMembers(conversationId);
  const other = conversation.type === 'direct' ? members.find((m) => m.id !== userId) : null;
  const isGroup = conversation.type === 'group';
  const manager = isGroup && ['owner', 'admin'].includes(membership.role);
  const bans = manager ? await getBannedMembers(conversationId) : [];
  return {
    id: conversation.id,
    type: conversation.type,
    title: isGroup ? conversation.name || 'Group' : other?.displayName || 'Conversation',
    otherUserId: conversation.type === 'direct' ? other?.id || null : null,
    avatarColor: isGroup ? conversation.avatar_color || '#6a5acd' : other?.avatarColor || '#00a884',
    avatarUrl: isGroup ? conversationAvatarUrlFor(conversation) : other?.avatarUrl || null,
    isGroup,
    online: conversation.type === 'direct' ? Boolean(other?.online) : false,
    lastSeen: conversation.type === 'direct' ? other?.lastSeen || null : null,
    myRole: membership.role,
    myRestricted: isGroup ? Boolean(membership.restricted) : false,
    muted: Boolean(membership.muted),
    members,
    bans,
    createdAt: conversation.created_at
  };
}

async function getOrCreateDirect(userId, otherId) {
  if (!otherId || otherId === userId) {
    throw new ApiError(400, 'Choose another user', 'invalid_target');
  }
  const other = await one('SELECT id FROM users WHERE id = ? LIMIT 1', [otherId]);
  if (!other) throw new ApiError(404, 'User not found', 'not_found');

  const key = [userId, otherId].sort().join(':');
  const existing = await one('SELECT * FROM conversations WHERE direct_key = ? LIMIT 1', [key]);
  if (existing) return existing;

  try {
    return await withTransaction(async (conn) => {
      const id = randomId();
      await conn.execute(
        `INSERT INTO conversations (id, type, direct_key, created_by, created_at, last_message_at)
         VALUES (?, 'direct', ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
        [id, key, userId]
      );
      await conn.execute(
        `INSERT INTO conversation_members (conversation_id, user_id, role)
         VALUES (?, ?, 'member'), (?, ?, 'member')`,
        [id, userId, id, otherId]
      );
      const [rows] = await conn.execute('SELECT * FROM conversations WHERE id = ?', [id]);
      return rows[0];
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      const found = await one('SELECT * FROM conversations WHERE direct_key = ? LIMIT 1', [key]);
      if (found) return found;
    }
    throw error;
  }
}

async function createGroup(ownerId, name, memberIds) {
  const cleanName = String(name || '').trim().slice(0, 80);
  if (cleanName.length < 2) throw new ApiError(400, 'Group name is too short', 'invalid_name');
  const unique = [...new Set((memberIds || []).filter((id) => id && id !== ownerId))];
  if (!unique.length) throw new ApiError(400, 'Choose at least one member', 'no_members');

  const found = await query(
    `SELECT id FROM users WHERE id IN (${unique.map(() => '?').join(',')})`,
    unique
  );
  if (found.length !== unique.length) throw new ApiError(400, 'One of the members was not found', 'invalid_member');

  const id = randomId();
  const colors = ['#6a5acd', '#e67e22', '#16a085', '#c0392b', '#2980b9', '#8e44ad'];
  const color = colors[Math.floor(Math.random() * colors.length)];

  await withTransaction(async (conn) => {
    await conn.execute(
      `INSERT INTO conversations (id, type, name, avatar_color, created_by, created_at, last_message_at)
       VALUES (?, 'group', ?, ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
      [id, cleanName, color, ownerId]
    );
    const values = [[id, ownerId, 'owner'], ...unique.map((uid) => [id, uid, 'member'])];
    await conn.execute(
      `INSERT INTO conversation_members (conversation_id, user_id, role) VALUES ${values
        .map(() => '(?, ?, ?)')
        .join(', ')}`,
      values.flat()
    );
  });

  await appendSystemMessage(id, ownerId, `Created group ${cleanName}`);
  return getConversation(id);
}

async function appendSystemMessage(conversationId, actorId, text) {
  const id = randomId();
  const enc = encryptText(text);
  await query(
    `INSERT INTO messages (id, conversation_id, sender_id, type, body_enc, body_iv, body_tag)
     VALUES (?, ?, ?, 'system', ?, ?, ?)`,
    [id, conversationId, actorId, enc.enc, enc.iv, enc.tag]
  );
  await query('UPDATE conversations SET last_message_at = UTC_TIMESTAMP(3) WHERE id = ?', [conversationId]);
  const row = await one(
    `SELECT m.*, u.username, u.display_name, u.avatar_color, u.avatar_path, u.avatar_version
     FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ?`,
    [id]
  );
  const { decryptText } = require('../crypto');
  const message = {
    id: row.id,
    seq: Number(row.seq),
    conversationId: row.conversation_id,
    sender: {
      id: row.sender_id,
      displayName: row.display_name,
      avatarColor: row.avatar_color,
      avatarUrl: avatarUrlFor({
        id: row.sender_id,
        avatar_path: row.avatar_path,
        avatar_version: row.avatar_version
      }),
      username: row.username
    },
    type: 'system',
    text: decryptText(row.body_enc, row.body_iv, row.body_tag),
    createdAt: row.created_at,
    receipts: [],
    reactions: []
  };
  emitToConversation(conversationId, 'message:new', message);
  return message;
}

async function addMember(conversationId, actorId, targetId) {
  const conversation = await getConversation(conversationId);
  if (!conversation) throw new ApiError(404, 'Conversation not found', 'not_found');
  if (conversation.type !== 'group') throw new ApiError(400, 'Members can only be added to groups', 'invalid_type');
  const actor = await requireMembership(conversationId, actorId);
  if (!['owner', 'admin'].includes(actor.role) || actor.restricted) {
    throw new ApiError(403, 'You need admin permission and must not be restricted', 'forbidden');
  }
  const target = await one('SELECT * FROM users WHERE id = ? LIMIT 1', [targetId]);
  if (!target) throw new ApiError(404, 'User not found', 'not_found');
  const banned = await one(
    'SELECT 1 AS found FROM conversation_bans WHERE conversation_id = ? AND user_id = ? LIMIT 1',
    [conversationId, targetId]
  );
  if (banned) {
    throw new ApiError(403, 'This user is banned from the group. Lift the ban first.', 'banned');
  }
  const exists = await getMembership(conversationId, targetId);
  if (exists) return getConversationDetails(conversationId, actorId);
  await query(
    `INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'member')`,
    [conversationId, targetId]
  );
  await joinUserToConversation(targetId, conversationId);
  emitToUser(targetId, 'conversation:new', { conversationId });
  await appendSystemMessage(conversationId, actorId, `Added ${target.display_name} to the group`);
  return getConversationDetails(conversationId, actorId);
}

async function leaveConversation(conversationId, userId) {
  const conversation = await getConversation(conversationId);
  if (!conversation) throw new ApiError(404, 'Conversation not found', 'not_found');
  const member = await requireMembership(conversationId, userId);
  if (conversation.type === 'direct') throw new ApiError(400, 'You cannot leave a direct conversation', 'invalid_type');

  const remaining = await query(
    `SELECT cm.user_id, cm.role, u.display_name
     FROM conversation_members cm
     JOIN users u ON u.id = cm.user_id
     WHERE cm.conversation_id = ? AND cm.user_id <> ?
     ORDER BY FIELD(cm.role, 'admin', 'member'), cm.joined_at ASC`,
    [conversationId, userId]
  );
  await query('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?', [conversationId, userId]);
  await removeUserFromConversation(userId, conversationId);

  if (!remaining.length) {
    removeStoredFile(conversation.avatar_path);
    await query('DELETE FROM conversations WHERE id = ?', [conversationId]);
    return { deleted: true };
  }
  if (member.role === 'owner') {
    const next = remaining.find((row) => row.role === 'admin') || remaining[0];
    await query(
      `UPDATE conversation_members SET role = 'owner' WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, next.user_id]
    );
    await appendSystemMessage(conversationId, userId, 'Left the group');
    await appendSystemMessage(
      conversationId,
      userId,
      `${next.display_name} is now the group owner`
    );
  } else {
    await appendSystemMessage(conversationId, userId, 'Left the group');
  }
  return { deleted: false };
}

async function updateGroup(conversationId, userId, { name, avatarColor }) {
  const { conversation } = await requireGroupManager(conversationId, userId);
  const sets = [];
  const values = [];
  if (name !== undefined) {
    const clean = String(name).trim().slice(0, 80);
    if (clean.length < 2) throw new ApiError(400, 'Group name is too short', 'invalid_name');
    sets.push('name = ?');
    values.push(clean);
  }
  if (avatarColor !== undefined) {
    if (!/^#[0-9a-f]{6}$/i.test(avatarColor)) throw new ApiError(400, 'Invalid color', 'invalid_color');
    sets.push('avatar_color = ?');
    values.push(avatarColor);
  }
  if (sets.length) {
    values.push(conversationId);
    await query(`UPDATE conversations SET ${sets.join(', ')} WHERE id = ?`, values);
    emitToConversation(conversationId, 'conversation:updated', { conversationId });
  }
  return getConversationDetails(conversationId, userId);
}

async function setGroupAvatar(conversationId, userId, file) {
  const { conversation } = await requireGroupManager(conversationId, userId);
  if (!file?.buffer?.length) throw new ApiError(400, 'Choose a photo first', 'missing_avatar');
  const mime = detectImageMime(file.buffer);
  if (!mime) {
    throw new ApiError(415, 'Unsupported image format. Use JPG, PNG, WebP, or GIF.', 'invalid_avatar_type');
  }

  const filename = `${conversationId}-${Date.now()}-${randomId()}.bin`;
  const relativePath = `avatars/groups/${filename}`;
  await fs.promises.writeFile(path.join(GROUP_AVATAR_DIR, filename), encryptBuffer(file.buffer));

  try {
    await query(
      `UPDATE conversations
       SET avatar_path = ?, avatar_mime = ?, avatar_version = avatar_version + 1
       WHERE id = ?`,
      [relativePath, mime, conversationId]
    );
  } catch (error) {
    removeStoredFile(relativePath);
    throw error;
  }

  if (conversation.avatar_path && conversation.avatar_path !== relativePath) {
    removeStoredFile(conversation.avatar_path);
  }
  emitToConversation(conversationId, 'conversation:updated', { conversationId });
  return getConversationDetails(conversationId, userId);
}

async function removeGroupAvatar(conversationId, userId) {
  const { conversation } = await requireGroupManager(conversationId, userId);
  if (!conversation.avatar_path) return getConversationDetails(conversationId, userId);
  await query(
    `UPDATE conversations
     SET avatar_path = NULL, avatar_mime = NULL, avatar_version = avatar_version + 1
     WHERE id = ?`,
    [conversationId]
  );
  removeStoredFile(conversation.avatar_path);
  emitToConversation(conversationId, 'conversation:updated', { conversationId });
  return getConversationDetails(conversationId, userId);
}

async function getGroupAvatar(conversationId, userId) {
  await requireMembership(conversationId, userId);
  const conversation = await getConversation(conversationId);
  if (!conversation?.avatar_path) throw new ApiError(404, 'Photo not found', 'not_found');
  const root = path.resolve(UPLOAD_DIR);
  const target = path.resolve(UPLOAD_DIR, conversation.avatar_path);
  if (!target.startsWith(`${root}${path.sep}`)) {
    throw new ApiError(404, 'Photo not found', 'not_found');
  }
  let encrypted;
  try {
    encrypted = await fs.promises.readFile(target);
  } catch {
    throw new ApiError(404, 'Photo not found', 'not_found');
  }
  return {
    buffer: decryptBuffer(encrypted),
    mime: IMAGE_MIME_TYPES.has(conversation.avatar_mime) ? conversation.avatar_mime : 'image/jpeg'
  };
}

async function removeMember(conversationId, actorId, targetId) {
  const { actor } = await requireGroupManager(conversationId, actorId);
  const target = await getMemberTarget(conversationId, targetId);
  if (!canManageMember(actor.role, target.role)) {
    throw new ApiError(403, 'You do not have permission to manage this member', 'forbidden');
  }
  await query('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?', [
    conversationId,
    targetId
  ]);
  await removeUserFromConversation(targetId, conversationId);
  await appendSystemMessage(conversationId, actorId, `Removed ${target.display_name} from the group`);
  emitToUser(targetId, 'conversation:removed', { conversationId, reason: 'removed' });
  emitToConversation(conversationId, 'conversation:updated', { conversationId });
  return getConversationDetails(conversationId, actorId);
}

async function setMemberRestricted(conversationId, actorId, targetId, restricted) {
  const { actor } = await requireGroupManager(conversationId, actorId);
  const target = await getMemberTarget(conversationId, targetId);
  if (!canManageMember(actor.role, target.role)) {
    throw new ApiError(403, 'You do not have permission to manage this member', 'forbidden');
  }
  const value = restricted ? 1 : 0;
  await query(
    'UPDATE conversation_members SET restricted = ? WHERE conversation_id = ? AND user_id = ?',
    [value, conversationId, targetId]
  );
  await appendSystemMessage(
    conversationId,
    actorId,
    value ? `Restricted ${target.display_name}` : `Unrestricted ${target.display_name}`
  );
  emitToConversation(conversationId, 'conversation:updated', { conversationId });
  return getConversationDetails(conversationId, actorId);
}

async function setMemberRole(conversationId, actorId, targetId, role) {
  const { actor } = await requireGroupManager(conversationId, actorId);
  const target = await getMemberTarget(conversationId, targetId);
  if (!['admin', 'member'].includes(role)) {
    throw new ApiError(400, 'Invalid role', 'invalid_role');
  }
  if (target.role === 'owner') {
    throw new ApiError(403, 'The group owner role cannot be changed', 'forbidden');
  }
  if (role === 'admin') {
    if (target.role !== 'member') return getConversationDetails(conversationId, actorId);
  } else {
    if (actor.role !== 'owner') {
      throw new ApiError(403, 'Only the group owner can remove admin privileges', 'forbidden');
    }
    if (target.role !== 'admin') return getConversationDetails(conversationId, actorId);
  }
  await query(
    'UPDATE conversation_members SET role = ? WHERE conversation_id = ? AND user_id = ?',
    [role, conversationId, targetId]
  );
  await appendSystemMessage(
    conversationId,
    actorId,
    role === 'admin'
      ? `Made ${target.display_name} a group admin`
      : `Removed admin privileges from ${target.display_name}`
  );
  emitToConversation(conversationId, 'conversation:updated', { conversationId });
  return getConversationDetails(conversationId, actorId);
}

async function banMember(conversationId, actorId, targetId) {
  const { actor } = await requireGroupManager(conversationId, actorId);
  if (targetId === actorId) throw new ApiError(400, 'You cannot ban yourself', 'invalid_target');
  const target = await one(
    `SELECT id, username, display_name, avatar_color, avatar_path, avatar_version, about
     FROM users WHERE id = ? LIMIT 1`,
    [targetId]
  );
  if (!target) throw new ApiError(404, 'User not found', 'not_found');
  const membership = await getMembership(conversationId, targetId);
  if (membership) {
    if (!canManageMember(actor.role, membership.role)) {
      throw new ApiError(403, 'You do not have permission to manage this member', 'forbidden');
    }
    await query('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?', [
      conversationId,
      targetId
    ]);
    await removeUserFromConversation(targetId, conversationId);
  } else {
    const existing = await one(
      'SELECT 1 AS found FROM conversation_bans WHERE conversation_id = ? AND user_id = ? LIMIT 1',
      [conversationId, targetId]
    );
    if (existing) return getConversationDetails(conversationId, actorId);
  }
  await query(
    `INSERT INTO conversation_bans (conversation_id, user_id, banned_by)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE banned_by = VALUES(banned_by), created_at = UTC_TIMESTAMP(3)`,
    [conversationId, targetId, actorId]
  );
  await appendSystemMessage(conversationId, actorId, `Banned ${target.display_name} from the group`);
  emitToUser(targetId, 'conversation:removed', { conversationId, reason: 'banned' });
  emitToConversation(conversationId, 'conversation:updated', { conversationId });
  return getConversationDetails(conversationId, actorId);
}

async function unbanMember(conversationId, actorId, targetId) {
  await requireGroupManager(conversationId, actorId);
  const target = await one(
    'SELECT id, display_name FROM users WHERE id = ? LIMIT 1',
    [targetId]
  );
  if (!target) throw new ApiError(404, 'User not found', 'not_found');
  const ban = await one(
    'SELECT 1 AS found FROM conversation_bans WHERE conversation_id = ? AND user_id = ? LIMIT 1',
    [conversationId, targetId]
  );
  if (!ban) return getConversationDetails(conversationId, actorId);
  await query('DELETE FROM conversation_bans WHERE conversation_id = ? AND user_id = ?', [
    conversationId,
    targetId
  ]);
  await appendSystemMessage(conversationId, actorId, `Unbanned ${target.display_name}`);
  emitToConversation(conversationId, 'conversation:updated', { conversationId });
  return getConversationDetails(conversationId, actorId);
}

module.exports = {
  memberUser,
  getConversation,
  getMembership,
  requireMembership,
  getMembers,
  listConversations,
  getConversationDetails,
  getOrCreateDirect,
  createGroup,
  appendSystemMessage,
  addMember,
  leaveConversation,
  updateGroup,
  setGroupAvatar,
  removeGroupAvatar,
  getGroupAvatar,
  removeMember,
  setMemberRestricted,
  setMemberRole,
  banMember,
  unbanMember
};
