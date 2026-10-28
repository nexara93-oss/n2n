const { initDatabase, query, one, closePool } = require('../src/db');
const { hashPassword } = require('../src/auth');
const { randomId, encryptText } = require('../src/crypto');

const DEMO_PASSWORD = '12345678';

async function createUser(username, displayName, color, about) {
  const existing = await one('SELECT * FROM users WHERE username = ? LIMIT 1', [username]);
  if (existing) return existing;
  const id = randomId();
  const hash = await hashPassword(DEMO_PASSWORD);
  await query(
    `INSERT INTO users (id, username, display_name, password_hash, avatar_color, about)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, username, displayName, hash, color, about]
  );
  return one('SELECT * FROM users WHERE id = ?', [id]);
}

async function addMessage(conversationId, senderId, text, minutesAgo) {
  const id = randomId();
  const enc = encryptText(text);
  const result = await query(
    `INSERT INTO messages (id, conversation_id, sender_id, type, body_enc, body_iv, body_tag, created_at)
     VALUES (?, ?, ?, 'text', ?, ?, ?, DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? MINUTE))`,
    [id, conversationId, senderId, enc.enc, enc.iv, enc.tag, minutesAgo]
  );
  return Number(result.insertId);
}

async function seedDatabase({ quiet = false } = {}) {
  await initDatabase({ quiet });
  const count = await one('SELECT COUNT(*) AS c FROM users');
  if (Number(count.c) > 0) {
    if (!quiet) console.log('[seed] users already exist — skipped');
    return { skipped: true };
  }

  const ahmad = await createUser('ahmad', 'Ahmad', '#00a884', 'Working on N2N');
  const sara = await createUser('sara', 'Sara', '#6a5acd', 'Coffee and code');
  const omar = await createUser('omar', 'Omar', '#e67e22', 'UI designer');

  const conversationId = randomId();
  await query(
    `INSERT INTO conversations (id, type, name, avatar_color, created_by, created_at, last_message_at)
     VALUES (?, 'group', 'N2N Team', '#00a884', ?, DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 20 MINUTE), UTC_TIMESTAMP(3))`,
    [conversationId, ahmad.id]
  );
  await query(
    `INSERT INTO conversation_members (conversation_id, user_id, role) VALUES
     (?, ?, 'owner'), (?, ?, 'member'), (?, ?, 'member')`,
    [conversationId, ahmad.id, conversationId, sara.id, conversationId, omar.id]
  );

  const seqs = [];
  seqs.push(await addMessage(conversationId, ahmad.id, 'Welcome to N2N 👋', 18));
  seqs.push(await addMessage(conversationId, sara.id, 'The interface is really fast! I like the look.', 15));
  seqs.push(await addMessage(conversationId, omar.id, 'Ready to test on phone and desktop.', 12));
  seqs.push(await addMessage(conversationId, ahmad.id, 'Great. Send any feedback here.', 8));

  await query(
    'UPDATE conversations SET last_message_at = UTC_TIMESTAMP(3) WHERE id = ?',
    [conversationId]
  );
  await query(
    `UPDATE conversation_members SET last_read_seq = ? WHERE conversation_id = ? AND user_id IN (?, ?)`,
    [seqs[seqs.length - 1], conversationId, sara.id, omar.id]
  );

  if (!quiet) {
    console.log('[seed] demo users ready');
    console.log(`  ahmad / ${DEMO_PASSWORD}`);
    console.log(`  sara  / ${DEMO_PASSWORD}`);
    console.log(`  omar  / ${DEMO_PASSWORD}`);
  }
  return { skipped: false, password: DEMO_PASSWORD };
}

if (require.main === module) {
  seedDatabase()
    .then(async () => {
      await closePool();
      console.log('[seed] done');
    })
    .catch(async (error) => {
      console.error('[seed] failed', error);
      try { await closePool(); } catch {}
      process.exit(1);
    });
}

module.exports = { seedDatabase, DEMO_PASSWORD };
