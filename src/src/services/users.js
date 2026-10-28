const { query, one } = require('../db');
const { publicUser } = require('../auth');
const { escapeLike } = require('../validation');
const { isOnline } = require('../realtime');

function presenceUser(row) {
  const user = publicUser(row);
  return { ...user, online: isOnline(row.id) };
}

async function findUserById(id) {
  const row = await one('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
  return row || null;
}

async function searchUsers(term, currentUserId) {
  const q = String(term || '').trim();
  const like = `%${escapeLike(q)}%`;
  const rows = await query(
    `SELECT id, username, display_name, avatar_color, avatar_path, avatar_version, about, last_seen, created_at
     FROM users
     WHERE id <> ? AND (username LIKE ? OR display_name LIKE ?)
     ORDER BY display_name ASC
     LIMIT 30`,
    [currentUserId, like, like]
  );
  return rows.map(presenceUser);
}

async function listAllUsers(currentUserId) {
  const rows = await query(
    `SELECT id, username, display_name, avatar_color, avatar_path, avatar_version, about, last_seen, created_at
     FROM users
     WHERE id <> ?
     ORDER BY display_name ASC
     LIMIT 100`,
    [currentUserId]
  );
  return rows.map(presenceUser);
}

async function updateProfile(userId, { displayName, about, avatarColor }) {
  const sets = [];
  const values = [];
  if (displayName !== undefined) {
    sets.push('display_name = ?');
    values.push(displayName);
  }
  if (about !== undefined) {
    sets.push('about = ?');
    values.push(about);
  }
  if (avatarColor !== undefined) {
    sets.push('avatar_color = ?');
    values.push(avatarColor);
  }
  if (!sets.length) return findUserById(userId);
  values.push(userId);
  await query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, values);
  return findUserById(userId);
}

module.exports = {
  findUserById,
  searchUsers,
  listAllUsers,
  updateProfile,
  presenceUser
};
