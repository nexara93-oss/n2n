const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const os = require('node:os');
const { createApp } = require('./src/app');
const { initRealtime } = require('./src/realtime');
const { closePool } = require('./src/db');
const {
  PORT,
  HOST,
  HTTPS_PORT,
  TLS_ENABLED,
  TLS_CERT,
  TLS_KEY,
  TLS_PFX,
  TLS_PFX_PASSPHRASE
} = require('./src/config');

function lanAddresses() {
  const addresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) addresses.push(entry.address);
    }
  }
  return addresses;
}

function tlsOptions() {
  if (!TLS_ENABLED) return null;
  if (TLS_CERT && TLS_KEY) {
    return {
      cert: fs.readFileSync(TLS_CERT),
      key: fs.readFileSync(TLS_KEY)
    };
  }
  return {
    pfx: fs.readFileSync(TLS_PFX),
    passphrase: TLS_PFX_PASSPHRASE
  };
}

function bareHostname(value) {
  const host = String(value || '').trim();
  if (host.startsWith('[')) return host.replace(/\]:\d+$/, ']');
  return host.replace(/:\d+$/, '');
}

function configureServer(server) {
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  return server;
}

async function listen(server, port, host) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  return server.address();
}

async function startServer({ port = PORT, host = HOST, httpsPort = HTTPS_PORT } = {}) {
  const app = createApp();
  const options = tlsOptions();
  const server = configureServer(
    options ? https.createServer(options, app) : http.createServer(app)
  );
  initRealtime(server);

  const securePort = options ? httpsPort || port : port;
  const addr = await listen(server, securePort, host);

  let redirectServer = null;
  if (options && httpsPort && httpsPort !== port) {
    redirectServer = http.createServer((req, res) => {
      if (req.url === '/api/health' || req.url?.startsWith('/api/health?')) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, service: 'n2n-chat', tls: true, time: new Date().toISOString() }));
        return;
      }
      const hostname = bareHostname(req.headers.host) || 'localhost';
      res.writeHead(308, {
        Location: `https://${hostname}:${addr.port}${req.url || '/'}`,
        'Cache-Control': 'no-store'
      });
      res.end();
    });
    configureServer(redirectServer);
    await listen(redirectServer, port, host);
  }

  const scheme = options ? 'https' : 'http';
  const isWildcard =
    addr.address === '0.0.0.0' || addr.address === '::' || addr.address === '::0';
  const shownHost = isWildcard ? 'localhost' : addr.address;
  console.log(`[n2n] ${scheme}://${shownHost}:${addr.port}`);
  if (isWildcard) {
    for (const address of lanAddresses()) {
      console.log(`[n2n] LAN: ${scheme}://${address}:${addr.port}`);
    }
  }
  if (redirectServer) {
    console.log(`[n2n] HTTP redirect: http://${shownHost}:${port} -> https://${shownHost}:${addr.port}`);
  }
  return { server, redirectServer, port: addr.port };
}

async function shutdown(signal) {
  console.log(`[n2n] ${signal} — shutting down`);
  try {
    await closePool();
  } catch {
    // ignore
  }
  process.exit(0);
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error('[n2n] failed to start', error);
    process.exit(1);
  });
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

module.exports = { startServer };
