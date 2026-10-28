/* End-to-end smoke test against a running N2N Chat server.
 * Usage: npm run smoke  (defaults to http://localhost:3000)
 */
const assert = require('node:assert/strict');

const BASE = (process.env.SMOKE_URL || 'http://localhost:3000').replace(/\/$/, '');

function log(name, extra = '') {
  console.log(`  ok  ${name}${extra ? ` — ${extra}` : ''}`);
}

async function request(cookie, path, { method = 'GET', body, form } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: form || (body === undefined ? undefined : JSON.stringify(body))
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    throw new Error(`${method} ${path} -> ${response.status}: ${text}`);
  }
  return { response, data };
}

async function login(username, password = '12345678') {
  const { response, data } = await request(null, '/api/auth/login', {
    method: 'POST',
    body: { username, password }
  });
  const setCookies = response.headers.getSetCookie?.() || [];
  const raw = setCookies[0] || response.headers.get('set-cookie') || '';
  const cookie = raw.split(';')[0];
  assert.ok(cookie, 'login must return a session cookie');
  return { cookie, user: data.user };
}

async function expectStatus(cookie, path, status, { method = 'GET', body, form } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: form || (body === undefined ? undefined : JSON.stringify(body))
  });
  const text = await response.text();
  assert.equal(
    response.status,
    status,
    `${method} ${path} -> expected ${status}, got ${response.status}: ${text}`
  );
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
}

async function main() {
  console.log(`N2N smoke test: ${BASE}`);

  const health = await request(null, '/api/health');
  assert.equal(health.data.ok, true);
  log('health');

  const ahmad = await login('ahmad');
  const sara = await login('sara');
  const omar = await login('omar');
  assert.equal(ahmad.user.username, 'ahmad');
  log('login', 'ahmad, sara, omar');

  const me = await request(ahmad.cookie, '/api/auth/me');
  assert.equal(me.data.user.id, ahmad.user.id);
  log('session');

  const invalid = await fetch(`${BASE}/api/users`, { headers: { cookie: 'n2n_session=bad' } });
  assert.equal(invalid.status, 401);
  log('reject invalid session');

  const users = await request(ahmad.cookie, `/api/users?q=${encodeURIComponent('Sara')}`);
  assert.ok(users.data.users.some((user) => user.id === sara.user.id));
  log('user search');

  const avatarBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  const avatarForm = new FormData();
  avatarForm.append('avatar', new Blob([avatarBytes], { type: 'image/png' }), 'avatar.png');
  const avatarUpload = await request(ahmad.cookie, '/api/auth/me/avatar', {
    method: 'POST',
    form: avatarForm
  });
  assert.match(avatarUpload.data.user.avatarUrl || '', /^\/api\/users\/[a-f0-9-]+\/avatar\?v=\d+$/);
  const avatarResponse = await fetch(`${BASE}${avatarUpload.data.user.avatarUrl}`, {
    headers: { cookie: sara.cookie }
  });
  assert.equal(avatarResponse.status, 200);
  assert.match(avatarResponse.headers.get('content-type') || '', /^image\/png/);
  const downloadedAvatar = Buffer.from(await avatarResponse.arrayBuffer());
  assert.deepEqual(downloadedAvatar, avatarBytes);
  log('profile avatar upload and encrypted download');

  const badAvatarForm = new FormData();
  badAvatarForm.append('avatar', new Blob([Buffer.from('not an image')], { type: 'image/png' }), 'bad.png');
  const badAvatarResponse = await fetch(`${BASE}/api/auth/me/avatar`, {
    method: 'POST',
    headers: { cookie: ahmad.cookie },
    body: badAvatarForm
  });
  assert.equal(badAvatarResponse.status, 415);
  log('invalid avatar rejected');

  const avatarRemoved = await request(ahmad.cookie, '/api/auth/me/avatar', { method: 'DELETE' });
  assert.equal(avatarRemoved.data.user.avatarUrl, null);
  log('profile avatar removed');

  const direct = await request(ahmad.cookie, '/api/conversations/direct', {
    method: 'POST',
    body: { userId: sara.user.id }
  });
  const directId = direct.data.conversation.id;
  assert.ok(directId);
  assert.equal(direct.data.conversation.otherUserId, sara.user.id);
  log('direct conversation');

  const directAgain = await request(sara.cookie, '/api/conversations/direct', {
    method: 'POST',
    body: { userId: ahmad.user.id }
  });
  assert.equal(directAgain.data.conversation.id, directId);
  log('direct conversation is reused');

  const emptyResponse = await fetch(`${BASE}/api/conversations/${directId}/messages`, {
    method: 'POST',
    headers: { cookie: ahmad.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ body: '   ' })
  });
  assert.equal(emptyResponse.status, 400);
  log('empty message rejected');

  const clientId = `smoke_${Date.now()}_a`;
  const sent = await request(ahmad.cookie, `/api/conversations/${directId}/messages`, {
    method: 'POST',
    body: { body: 'Hello from the N2N test', clientId }
  });
  const message = sent.data.message;
  assert.equal(message.text, 'Hello from the N2N test');
  assert.equal(message.sender.id, ahmad.user.id);
  log('send text');

  const duplicate = await request(ahmad.cookie, `/api/conversations/${directId}/messages`, {
    method: 'POST',
    body: { body: 'Different text', clientId }
  });
  assert.equal(duplicate.data.message.id, message.id);
  assert.equal(duplicate.data.message.text, 'Hello from the N2N test');
  log('idempotent clientId');

  const saraList = await request(sara.cookie, `/api/conversations/${directId}/messages`);
  const saraCopy = saraList.data.messages.find((item) => item.id === message.id);
  assert.ok(saraCopy);
  log('recipient loads message');

  await request(sara.cookie, `/api/conversations/${directId}/read`, {
    method: 'POST',
    body: { seq: message.seq }
  });
  const afterRead = await request(ahmad.cookie, `/api/conversations/${directId}/messages`);
  const readCopy = afterRead.data.messages.find((item) => item.id === message.id);
  const saraReceipt = readCopy.receipts.find((receipt) => receipt.userId === sara.user.id);
  assert.ok(saraReceipt?.readAt, 'read receipt should be recorded');
  log('read receipt');

  const form = new FormData();
  form.append('clientId', `smoke_${Date.now()}_pdf`);
  form.append('body', 'Sample PDF file');
  form.append('file', new Blob([Buffer.from('%PDF-1.4\n% smoke test\n%%EOF')], { type: 'application/pdf' }), 'smoke.pdf');
  const uploaded = await request(ahmad.cookie, `/api/conversations/${directId}/messages`, {
    method: 'POST',
    form
  });
  assert.equal(uploaded.data.message.type, 'file');
  assert.equal(uploaded.data.message.attachment.mime, 'application/pdf');
  const attachmentResponse = await fetch(`${BASE}${uploaded.data.message.attachment.url}`, {
    headers: { cookie: sara.cookie }
  });
  assert.equal(attachmentResponse.status, 200);
  assert.match(attachmentResponse.headers.get('content-type') || '', /application\/pdf/);
  const attachmentBytes = Buffer.from(await attachmentResponse.arrayBuffer());
  assert.match(attachmentBytes.toString(), /^%PDF-1\.4/);
  log('encrypted PDF upload and download');

  const reaction = await request(sara.cookie, `/api/messages/${message.id}/reactions`, {
    method: 'POST',
    body: { emoji: '👍' }
  });
  assert.ok(reaction.data.reactions.some((item) => item.emoji === '👍' && item.me));
  log('reaction');

  const group = await request(ahmad.cookie, '/api/conversations/group', {
    method: 'POST',
    body: { name: 'Test Group', memberIds: [sara.user.id] }
  });
  const groupId = group.data.conversation.id;
  assert.equal(group.data.conversation.isGroup, true);
  log('create group');

  const added = await request(ahmad.cookie, `/api/conversations/${groupId}/members`, {
    method: 'POST',
    body: { userId: omar.user.id }
  });
  assert.ok(added.data.conversation.members.some((member) => member.id === omar.user.id));
  log('add group member');

  const renamed = await request(ahmad.cookie, `/api/conversations/${groupId}`, {
    method: 'PATCH',
    body: { name: 'N2N Test Group' }
  });
  assert.equal(renamed.data.conversation.title, 'N2N Test Group');
  log('rename group');

  const groupMessage = await request(sara.cookie, `/api/conversations/${groupId}/messages`, {
    method: 'POST',
    body: { body: 'Message inside the group', clientId: `smoke_${Date.now()}_g` }
  });
  assert.equal(groupMessage.data.message.sender.id, sara.user.id);
  log('group message');

  const removed = await request(omar.cookie, `/api/conversations/${groupId}/leave`, {
    method: 'DELETE'
  });
  assert.equal(removed.data.deleted, false);
  const omarConversations = await request(omar.cookie, '/api/conversations');
  assert.ok(!omarConversations.data.conversations.some((item) => item.id === groupId));
  log('leave group');

  const groupAvatarForm = new FormData();
  groupAvatarForm.append('avatar', new Blob([avatarBytes], { type: 'image/png' }), 'group.png');
  const groupAvatar = await request(ahmad.cookie, `/api/conversations/${groupId}/avatar`, {
    method: 'POST',
    form: groupAvatarForm
  });
  assert.match(
    groupAvatar.data.conversation.avatarUrl || '',
    /^\/api\/conversations\/[a-f0-9-]+\/avatar\?v=\d+$/
  );
  const groupAvatarResponse = await fetch(`${BASE}${groupAvatar.data.conversation.avatarUrl}`, {
    headers: { cookie: sara.cookie }
  });
  assert.equal(groupAvatarResponse.status, 200);
  assert.match(groupAvatarResponse.headers.get('content-type') || '', /^image\/png/);
  assert.deepEqual(Buffer.from(await groupAvatarResponse.arrayBuffer()), avatarBytes);
  log('group avatar upload and encrypted download');

  await expectStatus(
    omar.cookie,
    `/api/conversations/${groupId}/avatar`,
    403,
    { method: 'POST', form: groupAvatarForm }
  );
  log('non-member cannot change group avatar');

  const promoted = await request(ahmad.cookie, `/api/conversations/${groupId}/members/${sara.user.id}`, {
    method: 'PATCH',
    body: { role: 'admin' }
  });
  assert.equal(
    promoted.data.conversation.members.find((member) => member.id === sara.user.id)?.role,
    'admin'
  );
  log('owner promotes admin');

  const reAdded = await request(ahmad.cookie, `/api/conversations/${groupId}/members`, {
    method: 'POST',
    body: { userId: omar.user.id }
  });
  assert.ok(reAdded.data.conversation.members.some((member) => member.id === omar.user.id));
  log('re-add member');

  const restricted = await request(
    sara.cookie,
    `/api/conversations/${groupId}/members/${omar.user.id}/restrict`,
    { method: 'POST', body: { restricted: true } }
  );
  assert.equal(
    restricted.data.conversation.members.find((member) => member.id === omar.user.id)?.restricted,
    true
  );
  await expectStatus(omar.cookie, `/api/conversations/${groupId}/messages`, 403, {
    method: 'POST',
    body: { body: 'Message from a restricted member', clientId: `smoke_${Date.now()}_restricted` }
  });
  await expectStatus(
    omar.cookie,
    `/api/messages/${groupMessage.data.message.id}/reactions`,
    403,
    { method: 'POST', body: { emoji: '👍' } }
  );
  log('admin restricts member and server rejects messages/reactions');

  const unrestricted = await request(
    sara.cookie,
    `/api/conversations/${groupId}/members/${omar.user.id}/restrict`,
    { method: 'POST', body: { restricted: false } }
  );
  assert.equal(
    unrestricted.data.conversation.members.find((member) => member.id === omar.user.id)?.restricted,
    false
  );
  const afterUnrestrict = await request(omar.cookie, `/api/conversations/${groupId}/messages`, {
    method: 'POST',
    body: { body: 'Message after the restriction was lifted', clientId: `smoke_${Date.now()}_unrestricted` }
  });
  assert.ok(afterUnrestrict.data.message.id);
  log('admin lifts restriction and member can send again');

  await expectStatus(
    sara.cookie,
    `/api/conversations/${groupId}/members/${ahmad.user.id}`,
    403,
    { method: 'DELETE' }
  );
  log('admin cannot remove owner');

  const promotedOmar = await request(
    ahmad.cookie,
    `/api/conversations/${groupId}/members/${omar.user.id}`,
    { method: 'PATCH', body: { role: 'admin' } }
  );
  assert.equal(
    promotedOmar.data.conversation.members.find((member) => member.id === omar.user.id)?.role,
    'admin'
  );
  await expectStatus(
    sara.cookie,
    `/api/conversations/${groupId}/members/${omar.user.id}/restrict`,
    403,
    { method: 'POST', body: { restricted: true } }
  );
  await expectStatus(
    sara.cookie,
    `/api/conversations/${groupId}/members/${omar.user.id}`,
    403,
    { method: 'DELETE' }
  );
  log('admin cannot manage another admin');

  const demoted = await request(
    ahmad.cookie,
    `/api/conversations/${groupId}/members/${omar.user.id}`,
    { method: 'PATCH', body: { role: 'member' } }
  );
  assert.equal(
    demoted.data.conversation.members.find((member) => member.id === omar.user.id)?.role,
    'member'
  );
  log('owner demotes admin');

  const removedByAdmin = await request(
    sara.cookie,
    `/api/conversations/${groupId}/members/${omar.user.id}`,
    { method: 'DELETE' }
  );
  assert.ok(!removedByAdmin.data.conversation.members.some((member) => member.id === omar.user.id));
  await expectStatus(omar.cookie, `/api/conversations/${groupId}`, 403);
  log('admin removes regular member');

  const banned = await request(
    ahmad.cookie,
    `/api/conversations/${groupId}/members/${omar.user.id}/block`,
    { method: 'POST' }
  );
  assert.ok(banned.data.conversation.bans.some((member) => member.id === omar.user.id));
  await expectStatus(ahmad.cookie, `/api/conversations/${groupId}/members`, 403, {
    method: 'POST',
    body: { userId: omar.user.id }
  });
  const unbanned = await request(
    ahmad.cookie,
    `/api/conversations/${groupId}/members/${omar.user.id}/block`,
    { method: 'DELETE' }
  );
  assert.ok(!unbanned.data.conversation.bans.some((member) => member.id === omar.user.id));
  const readdedAfterBan = await request(ahmad.cookie, `/api/conversations/${groupId}/members`, {
    method: 'POST',
    body: { userId: omar.user.id }
  });
  assert.ok(readdedAfterBan.data.conversation.members.some((member) => member.id === omar.user.id));
  log('ban blocks re-adding until unban');

  const ownerRemovesAdmin = await request(
    ahmad.cookie,
    `/api/conversations/${groupId}/members/${sara.user.id}`,
    { method: 'DELETE' }
  );
  assert.ok(
    !ownerRemovesAdmin.data.conversation.members.some((member) => member.id === sara.user.id)
  );
  await expectStatus(sara.cookie, `/api/conversations/${groupId}`, 403);
  log('owner removes admin');

  const groupAvatarRemoved = await request(ahmad.cookie, `/api/conversations/${groupId}/avatar`, {
    method: 'DELETE'
  });
  assert.equal(groupAvatarRemoved.data.conversation.avatarUrl, null);
  log('group avatar removed');

  const deleted = await request(ahmad.cookie, `/api/messages/${message.id}`, { method: 'DELETE' });
  assert.equal(deleted.data.deleted, true);
  const afterDelete = await request(ahmad.cookie, `/api/conversations/${directId}/messages`);
  const deletedCopy = afterDelete.data.messages.find((item) => item.id === message.id);
  assert.equal(deletedCopy.deleted, true);
  assert.equal(deletedCopy.text, null);
  assert.deepEqual(deletedCopy.reactions, []);
  const deletedReaction = await fetch(`${BASE}/api/messages/${message.id}/reactions`, {
    method: 'POST',
    headers: { cookie: sara.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ emoji: '👍' })
  });
  assert.equal(deletedReaction.status, 404);
  log('delete message, clear reactions, reject reactions on deleted message');

  await request(ahmad.cookie, '/api/auth/logout', { method: 'POST' });
  const loggedOut = await fetch(`${BASE}/api/auth/me`, { headers: { cookie: ahmad.cookie } });
  assert.equal(loggedOut.status, 401);
  log('logout invalidates session');

  console.log('\nAll smoke checks passed.');
}

main().catch((error) => {
  console.error('\nSmoke test failed:', error.message);
  process.exit(1);
});
