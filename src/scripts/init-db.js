const { initDatabase, closePool } = require('../src/db');

initDatabase()
  .then(async () => {
    await closePool();
    console.log('[db] done');
  })
  .catch(async (error) => {
    console.error('[db] init failed', error);
    try { await closePool(); } catch {}
    process.exit(1);
  });
