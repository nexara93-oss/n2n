const { Server } = require('socket.io');
const cookie = require('cookie');
const { query } = require('./db');
const { getSessionUser } = require('./auth');
const { SESSION_COOKIE, APP_ORIGIN } = require('./config');

let io = null;
const online = new Map(); // userId -> Set<socketId>

function getIO() {
  return io;
}

function isOnline(userId) {
  const sockets = online.get(userId);
  return Boolean(sockets && sockets.size > 0);
}

function onlineUserIds() {
  return [...online.keys()];
}

function emitToConversation(conversationId, event, payload) {
  if (io) io.to(`conv:${conversationId}`).emit(event, payload);
}

function emitToUser(userId, event, payload) {
  if (io) io.to(`user:${userId}`).emit(event, payload);
}

async function broadcastUserUpdated(user) {
  if (!io || !user?.id) return;
  let rooms = [];
  try {
    const rows = await query(
      'SELECT conversation_id FROM conversation_members WHERE user_id = ?',
      [user.id]
    );
    rooms = rows.map((row) => `conv:${row.conversation_id}`);
  } catch (error) {
    console.error('[socket] failed to load user conversation rooms', error);
  }
  let target = io.to(`user:${user.id}`);
  for (const room of rooms) target = target.to(room);
  target.emit('user:updated', { user });
}

async function joinUserToConversation(userId, conversationId) {
  if (!io) return;
  io.in(`user:${userId}`).socketsJoin(`conv:${conversationId}`);
}

async function removeUserFromConversation(userId, conversationId) {
  if (!io) return;
  io.in(`user:${userId}`).socketsLeave(`conv:${conversationId}`);
}

function isSameHostOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (origin === APP_ORIGIN) return true;
  try {
    const parsed = new URL(origin);
    return parsed.host === req.headers.host;
  } catch {
    return false;
  }
}

function initRealtime(httpServer) {
  io = new Server(httpServer, {
    path: '/socket.io',
    maxHttpBufferSize: 100 * 1024,
    pingTimeout: 25000,
    pingInterval: 20000,
    cors: {
      // The handshake is authorized by allowRequest against the actual Host.
      // This keeps auth working on localhost, 127.0.0.1, LAN addresses and
      // custom domains without hard-coding every possible origin.
      origin: true,
      credentials: true
    },
    allowRequest(req, callback) {
      callback(null, isSameHostOrigin(req));
    }
  });

  io.use(async (socket, next) => {
    try {
      const raw = socket.handshake.headers.cookie || '';
      const parsed = cookie.parse(raw);
      const user = await getSessionUser(parsed[SESSION_COOKIE]);
      if (!user) return next(new Error('unauthorized'));
      socket.user = user;
      next();
    } catch (error) {
      next(error);
    }
  });

  io.on('connection', async (socket) => {
    const user = socket.user;
    const userId = user.id;
    const displayName = user.display_name;

    if (!online.has(userId)) online.set(userId, new Set());
    const wasOffline = online.get(userId).size === 0;
    online.get(userId).add(socket.id);

    socket.join(`user:${userId}`);

    try {
      const rooms = await query(
        'SELECT conversation_id FROM conversation_members WHERE user_id = ?',
        [userId]
      );
      for (const row of rooms) socket.join(`conv:${row.conversation_id}`);
    } catch (error) {
      console.error('[socket] failed to join rooms', error);
    }

    if (wasOffline) {
      io.emit('presence:update', { userId, online: true, lastSeen: null });
    }

    socket.emit('ready', { userId, online: true });

    socket.on('typing', async (payload = {}) => {
      const conversationId = String(payload.conversationId || '');
      if (!conversationId || !socket.rooms.has(`conv:${conversationId}`)) return;
      if (payload.typing) {
        try {
          const rows = await query(
            'SELECT restricted FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1',
            [conversationId, userId]
          );
          if (!rows[0] || rows[0].restricted) return;
        } catch (error) {
          console.error('[socket] failed to check typing permission', error);
          return;
        }
      }
      socket.to(`conv:${conversationId}`).emit('typing', {
        conversationId,
        userId,
        displayName,
        typing: Boolean(payload.typing)
      });
    });

    socket.on('disconnect', async () => {
      const sockets = online.get(userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          online.delete(userId);
          const lastSeen = new Date();
          try {
            await query('UPDATE users SET last_seen = ? WHERE id = ?', [lastSeen, userId]);
          } catch (error) {
            console.error('[socket] failed to update last_seen', error);
          }
          io.emit('presence:update', {
            userId,
            online: false,
            lastSeen: lastSeen.toISOString()
          });
        }
      }
    });
  });

  return io;
}

module.exports = {
  initRealtime,
  getIO,
  isOnline,
  onlineUserIds,
  emitToConversation,
  emitToUser,
  broadcastUserUpdated,
  joinUserToConversation,
  removeUserFromConversation
};
