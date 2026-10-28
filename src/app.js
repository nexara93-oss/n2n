const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { ROOT, APP_ORIGIN, TRUST_PROXY, IS_PROD } = require('./config');
const { ApiError } = require('./validation');
const authRoutes = require('./routes/auth');
const usersRoutes = require('./routes/users');
const conversationsRoutes = require('./routes/conversations');
const messagesRoutes = require('./routes/messages');

function createApp() {
  const app = express();
  const publicDir = path.join(ROOT, 'public');

  if (TRUST_PROXY) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          mediaSrc: ["'self'", 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"]
        }
      },
      strictTransportSecurity: false,
      crossOriginOpenerPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-origin' }
    })
  );

  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));
  app.use(cookieParser());

  app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    const ownOrigin = `${req.protocol}://${req.get('host')}`;
    if (origin && origin !== APP_ORIGIN && origin !== ownOrigin) {
      return res.status(403).json({ error: { code: 'bad_origin', message: 'Request from a disallowed origin' } });
    }
    next();
  });

  app.use('/api/auth', authRoutes);

  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      limit: 600,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: { code: 'rate_limit', message: 'Too many requests. Please wait a moment.' } }
    })
  );

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, service: 'n2n-chat', time: new Date().toISOString() });
  });

  app.use('/api/users', usersRoutes);
  app.use('/api/conversations', conversationsRoutes);
  app.use('/api/messages', messagesRoutes);

  app.use('/api', (req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Route not found' } });
  });

  app.use(
    express.static(publicDir, {
      etag: true,
      maxAge: IS_PROD ? '1h' : 0,
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-store');
      }
    })
  );

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use((req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Not found' } });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ApiError) {
      return res.status(error.status).json({ error: { code: error.code, message: error.message } });
    }
    if (error?.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: { code: 'file_too_large', message: 'File is too large' } });
    }
    if (error?.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: { code: 'unexpected_file', message: 'Unexpected file' } });
    }
    if (error?.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'body_too_large', message: 'Request is too large' } });
    }
    if (error?.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: { code: 'duplicate', message: 'Value is already in use' } });
    }
    console.error('[api]', error);
    res.status(500).json({
      error: {
        code: 'internal_error',
        message: IS_PROD ? 'An unexpected error occurred' : error.message || 'An unexpected error occurred'
      }
    });
  });

  return app;
}

module.exports = { createApp };
