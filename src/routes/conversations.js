const express = require('express');
const multer = require('multer');
const { authRequired } = require('../auth');
const { MAX_UPLOAD_BYTES, MAX_AVATAR_BYTES } = require('../config');
const {
  listConversations,
  getConversationDetails,
  getOrCreateDirect,
  createGroup,
  addMember,
  leaveConversation,
  updateGroup,
  getMembers,
  setGroupAvatar,
  removeGroupAvatar,
  getGroupAvatar,
  removeMember,
  setMemberRestricted,
  setMemberRole,
  banMember,
  unbanMember
} = require('../services/conversations');
const {
  getMessages,
  createMessage,
  markRead,
  markDelivered
} = require('../services/messages');
const {
  joinUserToConversation,
  emitToUser,
  emitToConversation
} = require('../realtime');

const router = express.Router();
router.use(authRequired);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 }
});

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AVATAR_BYTES, files: 1 }
});

router.get('/', async (req, res) => {
  res.json({ conversations: await listConversations(req.user.id) });
});

router.post('/direct', async (req, res) => {
  const otherId = String(req.body?.userId || '');
  const conversation = await getOrCreateDirect(req.user.id, otherId);
  const members = await getMembers(conversation.id);
  for (const member of members) {
    await joinUserToConversation(member.id, conversation.id);
    emitToUser(member.id, 'conversation:new', { conversationId: conversation.id });
  }
  const details = await getConversationDetails(conversation.id, req.user.id);
  res.status(201).json({ conversation: details });
});

router.post('/group', async (req, res) => {
  const name = String(req.body?.name || '');
  const memberIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(String) : [];
  const conversation = await createGroup(req.user.id, name, memberIds);
  const members = await getMembers(conversation.id);
  for (const member of members) {
    await joinUserToConversation(member.id, conversation.id);
    emitToUser(member.id, 'conversation:new', { conversationId: conversation.id });
  }
  const details = await getConversationDetails(conversation.id, req.user.id);
  res.status(201).json({ conversation: details });
});

router.get('/:id', async (req, res) => {
  res.json({ conversation: await getConversationDetails(req.params.id, req.user.id) });
});

router.get('/:id/avatar', async (req, res) => {
  const avatar = await getGroupAvatar(req.params.id, req.user.id);
  res.setHeader('Content-Type', avatar.mime);
  res.setHeader('Content-Length', String(avatar.buffer.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('Content-Disposition', 'inline; filename="group-avatar"');
  res.end(avatar.buffer);
});

router.post('/:id/avatar', avatarUpload.single('avatar'), async (req, res) => {
  const conversation = await setGroupAvatar(req.params.id, req.user.id, req.file);
  res.status(201).json({ conversation });
});

router.delete('/:id/avatar', async (req, res) => {
  const conversation = await removeGroupAvatar(req.params.id, req.user.id);
  res.json({ conversation });
});

router.get('/:id/messages', async (req, res) => {
  const result = await getMessages(req.params.id, req.user.id, {
    beforeSeq: req.query.beforeSeq,
    limit: req.query.limit
  });
  res.json(result);
});

router.post('/:id/messages', upload.single('file'), async (req, res) => {
  const message = await createMessage({
    conversationId: req.params.id,
    userId: req.user.id,
    text: req.body?.body || req.body?.text || '',
    file: req.file || null,
    clientId: req.body?.clientId || null,
    duration: req.body?.duration,
    sender: req.user
  });
  res.status(201).json({ message });
});

router.post('/:id/read', async (req, res) => {
  res.json(await markRead(req.params.id, req.user.id, req.body?.seq));
});

router.post('/:id/delivered', async (req, res) => {
  res.json(await markDelivered(req.params.id, req.user.id));
});

router.post('/:id/members', async (req, res) => {
  const userId = String(req.body?.userId || '');
  const details = await addMember(req.params.id, req.user.id, userId);
  await joinUserToConversation(userId, req.params.id);
  emitToConversation(req.params.id, 'conversation:updated', { conversationId: req.params.id });
  res.json({ conversation: details });
});

router.patch('/:id/members/:userId', async (req, res) => {
  const details = await setMemberRole(
    req.params.id,
    req.user.id,
    req.params.userId,
    String(req.body?.role || '')
  );
  res.json({ conversation: details });
});

router.post('/:id/members/:userId/restrict', async (req, res) => {
  const details = await setMemberRestricted(
    req.params.id,
    req.user.id,
    req.params.userId,
    Boolean(req.body?.restricted)
  );
  res.json({ conversation: details });
});

router.delete('/:id/members/:userId', async (req, res) => {
  const details = await removeMember(req.params.id, req.user.id, req.params.userId);
  res.json({ conversation: details });
});

router.post('/:id/members/:userId/block', async (req, res) => {
  const details = await banMember(req.params.id, req.user.id, req.params.userId);
  res.json({ conversation: details });
});

router.delete('/:id/members/:userId/block', async (req, res) => {
  const details = await unbanMember(req.params.id, req.user.id, req.params.userId);
  res.json({ conversation: details });
});

router.patch('/:id', async (req, res) => {
  const details = await updateGroup(req.params.id, req.user.id, {
    name: req.body?.name,
    avatarColor: req.body?.avatarColor
  });
  res.json({ conversation: details });
});

router.delete('/:id/leave', async (req, res) => {
  const result = await leaveConversation(req.params.id, req.user.id);
  emitToUser(req.user.id, 'conversation:removed', { conversationId: req.params.id });
  if (!result.deleted) {
    emitToConversation(req.params.id, 'conversation:updated', { conversationId: req.params.id });
  }
  res.json(result);
});

module.exports = router;
