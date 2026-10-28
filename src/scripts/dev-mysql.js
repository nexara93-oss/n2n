const { createDB } = require('mysql-memory-server');

async function main() {
  console.log('[dev] starting temporary MySQL (first run may download a binary)...');
  const db = await createDB({
    version: '8.4.13',
    dbName: 'n2n_chat',
    username: 'root',
    xEnabled: 'OFF',
    logLevel: 'ERROR',
    downloadBinaryOnce: true
  });

  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = String(db.port);
  process.env.DB_USER = db.username;
  process.env.DB_PASSWORD = '';
  process.env.DB_NAME = db.dbName;
  process.env.NODE_ENV = process.env.NODE_ENV || 'development';
  console.log(`[dev] mysql ready on 127.0.0.1:${db.port} (user ${db.username})`);

  const { initDatabase, closePool } = require('../src/db');
  const { seedDatabase } = require('./seed');

  await initDatabase();
  await seedDatabase({ quiet: true });

  const { startServer } = require('../server');
  const { server } = await startServer();

  const stop = async () => {
    try { server.close(); } catch {}
    try { await closePool(); } catch {}
    try { await db.stop(); } catch {}
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((error) => {
  console.error('[dev] failed', error);
  process.exit(1);
});
