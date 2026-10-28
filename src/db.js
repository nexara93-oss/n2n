const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');
const { DB, ROOT, IS_PROD } = require('./config');

if (!/^[a-zA-Z0-9_]+$/.test(DB.database)) {
  throw new Error('DB_NAME must contain only letters, numbers and underscores.');
}

const pool = mysql.createPool({
  ...DB,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_POOL_SIZE || 10),
  maxIdle: 10,
  idleTimeout: 60000,
  queueLimit: 0,
  charset: 'utf8mb4',
  timezone: 'Z',
  decimalNumbers: false,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000
});

async function query(sql, params = []) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

async function one(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

async function withTransaction(fn) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await fn(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      // ignore rollback errors
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function applyMigrations(connection, { quiet = false } = {}) {
  const [columns] = await connection.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'client_id'`,
    [DB.database]
  );
  if (!columns.length) {
    await connection.query(
      'ALTER TABLE messages ADD COLUMN client_id VARCHAR(64) NULL AFTER sender_id'
    );
    if (!quiet) console.log('[db] migration applied: messages.client_id');
  }

  const [indexes] = await connection.query(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'messages'
       AND COLUMN_NAME = 'client_id' AND NON_UNIQUE = 0
     LIMIT 1`,
    [DB.database]
  );
  if (!indexes.length) {
    await connection.query(
      'ALTER TABLE messages ADD UNIQUE KEY uq_messages_client (conversation_id, client_id)'
    );
    if (!quiet) console.log('[db] migration applied: uq_messages_client');
  }

  const [typeColumns] = await connection.query(
    `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'type'`,
    [DB.database]
  );
  const messageType = String(typeColumns[0]?.COLUMN_TYPE || '');
  if (!messageType.includes("'audio'") || !messageType.includes("'video'")) {
    await connection.query(
      "ALTER TABLE messages MODIFY COLUMN type ENUM('text', 'image', 'file', 'audio', 'video', 'system') NOT NULL DEFAULT 'text'"
    );
    if (!quiet) console.log('[db] migration applied: messages.type audio/video');
  }

  const [durationColumns] = await connection.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'attachment_duration'`,
    [DB.database]
  );
  if (!durationColumns.length) {
    await connection.query(
      'ALTER TABLE messages ADD COLUMN attachment_duration INT UNSIGNED NULL AFTER attachment_size'
    );
    if (!quiet) console.log('[db] migration applied: messages.attachment_duration');
  }

  const avatarColumns = [
    ['avatar_path', 'avatar_path VARCHAR(255) NULL AFTER avatar_color'],
    ['avatar_mime', 'avatar_mime VARCHAR(100) NULL AFTER avatar_path'],
    ['avatar_version', 'avatar_version INT UNSIGNED NOT NULL DEFAULT 0 AFTER avatar_mime']
  ];
  const [userColumns] = await connection.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users'`,
    [DB.database]
  );
  const existingUserColumns = new Set(userColumns.map((column) => column.COLUMN_NAME));
  for (const [name, definition] of avatarColumns) {
    if (existingUserColumns.has(name)) continue;
    await connection.query(`ALTER TABLE users ADD COLUMN ${definition}`);
    if (!quiet) console.log(`[db] migration applied: users.${name}`);
  }

  const conversationAvatarColumns = [
    ['avatar_path', 'avatar_path VARCHAR(255) NULL AFTER avatar_color'],
    ['avatar_mime', 'avatar_mime VARCHAR(100) NULL AFTER avatar_path'],
    ['avatar_version', 'avatar_version INT UNSIGNED NOT NULL DEFAULT 0 AFTER avatar_mime']
  ];
  const [conversationColumns] = await connection.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'conversations'`,
    [DB.database]
  );
  const existingConversationColumns = new Set(
    conversationColumns.map((column) => column.COLUMN_NAME)
  );
  for (const [name, definition] of conversationAvatarColumns) {
    if (existingConversationColumns.has(name)) continue;
    await connection.query(`ALTER TABLE conversations ADD COLUMN ${definition}`);
    if (!quiet) console.log(`[db] migration applied: conversations.${name}`);
  }

  const [memberColumns] = await connection.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'conversation_members' AND COLUMN_NAME = 'restricted'`,
    [DB.database]
  );
  if (!memberColumns.length) {
    await connection.query(
      'ALTER TABLE conversation_members ADD COLUMN restricted TINYINT(1) NOT NULL DEFAULT 0 AFTER muted'
    );
    if (!quiet) console.log('[db] migration applied: conversation_members.restricted');
  }

  const [aboutColumns] = await connection.query(
    `SELECT COLUMN_DEFAULT FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'about'`,
    [DB.database]
  );
  if (String(aboutColumns[0]?.COLUMN_DEFAULT ?? '') !== 'Available') {
    await connection.query(
      "ALTER TABLE users MODIFY COLUMN about VARCHAR(160) NOT NULL DEFAULT 'Available'"
    );
    if (!quiet) console.log('[db] migration applied: users.about default');
  }
}

async function initDatabase({ quiet = false } = {}) {
  const bootstrap = await mysql.createConnection({
    host: DB.host,
    port: DB.port,
    user: DB.user,
    password: DB.password,
    multipleStatements: true,
    charset: 'utf8mb4',
    timezone: 'Z'
  });

  try {
    await bootstrap.query(
      `CREATE DATABASE IF NOT EXISTS \`${DB.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await bootstrap.query(`USE \`${DB.database}\``);
    const schema = fs.readFileSync(path.join(ROOT, 'db', 'schema.sql'), 'utf8');
    await bootstrap.query(schema);
    await applyMigrations(bootstrap, { quiet });
    if (!quiet) {
      console.log(`[db] schema ready: ${DB.database}`);
    }
  } finally {
    await bootstrap.end();
  }
}

async function closePool() {
  await pool.end();
}

module.exports = {
  pool,
  query,
  one,
  withTransaction,
  initDatabase,
  closePool,
  IS_PROD
};
