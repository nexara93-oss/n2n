import { api } from './api.js';

/* ==========================================================================
   Helpers
   ========================================================================== */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function svgIcon(name, className = 'icon') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

function setIcon(button, name) {
  const use = button?.querySelector('use');
  if (use) use.setAttribute('href', `#i-${name}`);
}

function iconButton(name, label, className = 'icon-btn') {
  const button = el('button', className);
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(svgIcon(name));
  return button;
}

function uid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const part = () => Math.random().toString(16).slice(2, 10);
  return `${part()}-${part()}-${part()}-${part()}`;
}

function getInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 2).map((part) => [...part][0] || '').join('').toUpperCase();
}

function safeDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const timeFormatter = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit' });
const weekdayFormatter = new Intl.DateTimeFormat('en-US', { weekday: 'long' });
const shortDateFormatter = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short' });
const longDateFormatter = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'long', year: 'numeric' });

function dayKey(value) {
  const date = safeDate(value);
  if (!date) return '';
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function isSameDay(a, b) {
  return dayKey(a) === dayKey(b);
}

function isYesterday(value) {
  const date = safeDate(value);
  if (!date) return false;
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  return isSameDay(date, yesterday);
}

function formatTime(value) {
  const date = safeDate(value);
  return date ? timeFormatter.format(date) : '';
}

function formatListTime(value) {
  const date = safeDate(value);
  if (!date) return '';
  const now = new Date();
  if (isSameDay(date, now)) return timeFormatter.format(date);
  if (isYesterday(date)) return 'Yesterday';
  const diff = now.getTime() - date.getTime();
  if (diff >= 0 && diff < 6 * 24 * 60 * 60 * 1000) return weekdayFormatter.format(date);
  if (date.getFullYear() === now.getFullYear()) return shortDateFormatter.format(date);
  return longDateFormatter.format(date);
}

function formatDateLabel(value) {
  const date = safeDate(value);
  if (!date) return '';
  const now = new Date();
  if (isSameDay(date, now)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  const diff = now.getTime() - date.getTime();
  if (diff >= 0 && diff < 6 * 24 * 60 * 60 * 1000) return weekdayFormatter.format(date);
  if (date.getFullYear() === now.getFullYear()) return shortDateFormatter.format(date);
  return longDateFormatter.format(date);
}

function formatLastSeen(value) {
  const date = safeDate(value);
  if (!date) return 'Last seen unknown';
  const now = new Date();
  if (isSameDay(date, now)) return `Last seen today at ${timeFormatter.format(date)}`;
  if (isYesterday(date)) return `Last seen yesterday at ${timeFormatter.format(date)}`;
  return `Last seen ${formatDateLabel(date)}`;
}

function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  const number = value / 1024 ** index;
  return `${number >= 10 || index === 0 ? Math.round(number) : number.toFixed(1)} ${units[index]}`;
}

function paintAvatar(node, { name, color = '#00a884', group = false, online = false, size = '', avatarUrl = null } = {}) {
  if (!node) return;
  node.className = `avatar ${size}`.trim();
  node.style.setProperty('--avatar-color', color || '#00a884');
  node.replaceChildren();

  const paintFallback = () => {
    if (group) {
      node.append(svgIcon('users', 'icon avatar-icon'));
    } else {
      node.append(el('span', '', getInitials(name)));
    }
  };

  if (avatarUrl) {
    const image = el('img', 'avatar-img');
    image.src = avatarUrl;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.draggable = false;
    image.addEventListener('error', () => {
      image.remove();
      paintFallback();
    }, { once: true });
    node.append(image);
  } else {
    paintFallback();
  }
  if (online) node.append(el('span', 'presence-dot'));
}

function makeAvatar(options = {}) {
  const node = el('span', 'avatar');
  paintAvatar(node, options);
  return node;
}

function compareMessages(a, b) {
  const diff = Number(a.seq || 0) - Number(b.seq || 0);
  if (diff) return diff;
  const aTime = safeDate(a.createdAt)?.getTime() || 0;
  const bTime = safeDate(b.createdAt)?.getTime() || 0;
  return aTime - bTime;
}

function isImageType(type) {
  return typeof type === 'string' && type.startsWith('image/');
}

function isAudioType(type) {
  return typeof type === 'string' && type.startsWith('audio/');
}

function isVideoType(type) {
  return typeof type === 'string' && type.startsWith('video/');
}

function messageTypeForFile(file) {
  if (!file) return 'text';
  if (isImageType(file.type)) return 'image';
  if (isAudioType(file.type)) return 'audio';
  if (isVideoType(file.type)) return 'video';
  return 'file';
}

function formatDuration(milliseconds) {
  const total = Math.max(0, Math.round(Number(milliseconds || 0) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function appendRichText(node, text) {
  const value = String(text || '');
  const pattern = /https?:\/\/[^\s<>"']+/gi;
  let lastIndex = 0;
  let match;
  while ((match = pattern.exec(value))) {
    if (match.index > lastIndex) node.append(document.createTextNode(value.slice(lastIndex, match.index)));
    let url = match[0];
    let trailing = '';
    while (/[.,!?;:)\]}»”]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    if (url) {
      const link = el('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = url;
      node.append(link);
    }
    if (trailing) node.append(document.createTextNode(trailing));
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < value.length) node.append(document.createTextNode(value.slice(lastIndex)));
}

function debounce(fn, wait = 250) {
  let timer = 0;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

/* ==========================================================================
   Constants and state
   ========================================================================== */

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_AVATAR_BYTES = 8 * 1024 * 1024;
const MAX_RECORDING_MS = 5 * 60 * 1000;
const RECORDING_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
  'audio/mp4'
];
const REACTION_EMOJIS = ['❤️', '😂', '👍', '😮', '😢', '🙏'];
const EMOJIS = [
  '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣',
  '😊', '😇', '🙂', '🙃', '😉', '😌', '😍', '🥰',
  '😘', '😗', '😙', '😚', '😋', '😛', '😝', '😜',
  '🤪', '🤨', '🧐', '🤓', '😎', '🥳', '😏', '😒',
  '😞', '😔', '😟', '😕', '🙁', '☹️', '😣', '😖',
  '😫', '😩', '🥺', '😢', '😭', '😤', '😠', '😡',
  '🤬', '🤯', '😳', '🥵', '🥶', '😱', '😨', '😰',
  '😥', '😓', '🤗', '🤔', '🫣', '🤭', '🤫', '🤥',
  '😶', '😐', '😑', '😬', '🙄', '😯', '😦', '😧',
  '😮', '😲', '🥱', '😴', '🤤', '😪', '😵', '🤐',
  '🥴', '🤢', '🤮', '🤧', '😷', '🤒', '🤕', '🤑',
  '🤠', '😈', '👿', '👹', '👺', '🤡', '💩', '👻',
  '💀', '☠️', '👽', '👾', '🤖', '🎃', '😺', '😸',
  '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍',
  '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘',
  '👍', '👎', '👌', '✌️', '🤞', '🤟', '🤘', '🤙',
  '👈', '👉', '👆', '👇', '☝️', '✋', '🤚', '🖐️',
  '👏', '🙌', '👐', '🤲', '🤝', '🙏', '💪', '🫶',
  '🔥', '✨', '⭐', '🌟', '💫', '⚡', '💥', '💯',
  '🎉', '🎊', '🎁', '🎂', '☕', '🍵', '🌹', '🌻'
];
const AVATAR_COLORS = ['#00a884', '#2980b9', '#6a5acd', '#e67e22', '#c0392b', '#16a085', '#8e44ad', '#2c3e50'];

const state = {
  user: null,
  authMode: 'login',
  authBusy: false,
  conversations: [],
  activeId: null,
  activeConversation: null,
  messages: new Map(),
  loaded: new Set(),
  loadingMessages: new Set(),
  hasMore: new Map(),
  oldestSeq: new Map(),
  lastMarkedRead: new Map(),
  drafts: new Map(),
  socket: null,
  connected: false,
  typing: new Map(),
  typingTimers: new Map(),
  typingSent: new Set(),
  typingStopTimers: new Map(),
  search: '',
  usersCache: null,
  pendingFile: null,
  pendingPreviewUrl: null,
  modals: [],
  contextCleanup: null,
  muted: new Set(),
  notificationPermission: null,
  recording: null,
  recordingStarting: false,
  recordingTimer: 0,
  sendQueues: new Map(),
  tempSeq: Number.MAX_SAFE_INTEGER - 100000,
  scrollReadTimer: 0,
  unauthorizedHandled: false
};

const dom = {
  boot: $('#boot'),
  authScreen: $('#auth-screen'),
  authForm: $('#auth-form'),
  authTitle: $('#auth-title'),
  authSubtitle: $('#auth-subtitle'),
  authTabs: $$('.auth-tab'),
  authUsername: $('#auth-username'),
  authDisplayName: $('#auth-display-name'),
  authPassword: $('#auth-password'),
  authError: $('#auth-error'),
  authSubmit: $('#auth-submit'),
  displayNameField: $('#display-name-field'),
  demoChips: $$('.demo-chip'),
  mainScreen: $('#main-screen'),
  meAvatar: $('#me-avatar'),
  meName: $('#me-name'),
  meAbout: $('#me-about'),
  meButton: $('#me-button'),
  notificationsBtn: $('#notifications-btn'),
  newChatBtn: $('#new-chat-btn'),
  themeBtn: $('#theme-btn'),
  logoutBtn: $('#logout-btn'),
  conversationSearch: $('#conversation-search'),
  conversationList: $('#conversation-list'),
  emptyState: $('#empty-state'),
  emptyNewChat: $('#empty-new-chat'),
  chatView: $('#chat-view'),
  backBtn: $('#back-btn'),
  chatContact: $('#chat-contact'),
  chatAvatar: $('#chat-avatar'),
  chatTitle: $('#chat-title'),
  chatStatus: $('#chat-status'),
  chatNotificationsBtn: $('#chat-notifications-btn'),
  chatInfoBtn: $('#chat-info-btn'),
  messagesScroll: $('#messages-scroll'),
  loadOlder: $('#load-older'),
  messagesList: $('#messages-list'),
  typingIndicator: $('#typing-indicator'),
  typingText: $('#typing-text'),
  emojiPicker: $('#emoji-picker'),
  composer: $('#composer'),
  composerNotice: $('#composer-notice'),
  emojiBtn: $('#emoji-btn'),
  attachBtn: $('#attach-btn'),
  fileInput: $('#file-input'),
  voiceBtn: $('#voice-btn'),
  recordingBar: $('#recording-bar'),
  recordingTime: $('#recording-time'),
  recordCancel: $('#record-cancel'),
  recordStop: $('#record-stop'),
  attachmentPreview: $('#attachment-preview'),
  messageInput: $('#message-input'),
  sendBtn: $('#send-btn'),
  modalRoot: $('#modal-root'),
  toastRoot: $('#toast-root'),
  contextMenu: $('#context-menu'),
  lightbox: $('#lightbox'),
  lightboxClose: $('#lightbox-close'),
  lightboxImage: $('#lightbox-image')
};

/* ==========================================================================
   Theme, boot and auth
   ========================================================================== */

function getInitialTheme() {
  const saved = localStorage.getItem('n2n_theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
}

function applyTheme(theme) {
  const value = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = value;
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.content = value === 'dark' ? '#0b141a' : '#00a884';
  setIcon(dom.themeBtn, value === 'dark' ? 'sun' : 'moon');
  const label = value === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  dom.themeBtn.title = label;
  dom.themeBtn.setAttribute('aria-label', label);
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('n2n_theme', next);
  applyTheme(next);
}

function loadMuted() {
  try {
    const value = JSON.parse(localStorage.getItem('n2n_muted') || '[]');
    return new Set(Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveMuted() {
  localStorage.setItem('n2n_muted', JSON.stringify([...state.muted]));
}

function isMuted(conversationId) {
  return state.muted.has(conversationId);
}

function setAuthMode(mode) {
  state.authMode = mode === 'register' ? 'register' : 'login';
  const register = state.authMode === 'register';
  dom.authTabs.forEach((tab) => {
    const active = tab.dataset.authTab === state.authMode;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  dom.displayNameField.hidden = !register;
  dom.authTitle.textContent = register ? 'Create your account' : 'Welcome back';
  dom.authSubtitle.textContent = register
    ? 'One username, all your conversations in one place.'
    : 'Sign in to continue your conversations.';
  dom.authSubmit.textContent = register ? 'Create account' : 'Sign in';
  dom.authPassword.autocomplete = register ? 'new-password' : 'current-password';
  dom.authError.hidden = true;
  if (window.innerWidth > 860) {
    (register ? dom.authDisplayName : dom.authUsername).focus();
  }
}

function showAuthError(message) {
  if (!message) {
    dom.authError.hidden = true;
    dom.authError.textContent = '';
    return;
  }
  dom.authError.textContent = message;
  dom.authError.hidden = false;
}

async function onAuthSubmit(event) {
  event.preventDefault();
  if (state.authBusy) return;
  showAuthError('');
  const username = dom.authUsername.value.trim().toLowerCase();
  const displayName = dom.authDisplayName.value.trim();
  const password = dom.authPassword.value;
  const register = state.authMode === 'register';

  if (!username) return showAuthError('Enter your username.');
  if (register && displayName.length < 2) return showAuthError('Enter a display name (at least 2 characters).');
  if (!password) return showAuthError('Enter your password.');

  state.authBusy = true;
  dom.authSubmit.disabled = true;
  dom.authSubmit.textContent = register ? 'Creating account...' : 'Signing in...';
  try {
    const payload = register ? { username, displayName, password } : { username, password };
    const data = register
      ? await api.post('/api/auth/register', payload)
      : await api.post('/api/auth/login', payload);
    state.user = data.user;
    dom.authPassword.value = '';
    await enterApp();
  } catch (error) {
    showAuthError(error.message || 'Could not complete the operation.');
  } finally {
    state.authBusy = false;
    dom.authSubmit.disabled = false;
    dom.authSubmit.textContent =
      state.authMode === 'register' ? 'Create account' : 'Sign in';
  }
}

function paintMe() {
  if (!state.user) return;
  paintAvatar(dom.meAvatar, {
    name: state.user.displayName,
    color: state.user.avatarColor,
    avatarUrl: state.user.avatarUrl,
    size: 'avatar-sm'
  });
  dom.meName.textContent = state.user.displayName;
  dom.meAbout.textContent = state.user.about || `@${state.user.username}`;
}

async function enterApp() {
  state.unauthorizedHandled = false;
  dom.authScreen.hidden = true;
  dom.mainScreen.hidden = false;
  dom.mainScreen.classList.remove('chat-active');
  dom.chatView.hidden = true;
  dom.emptyState.hidden = false;
  paintMe();
  updateNotificationState();
  setConnection('connecting');
  connectSocket();
  await loadConversations({ quiet: true });

  const hash = location.hash.match(/^#c\/([a-f0-9-]{36})$/i);
  if (hash) {
    const conversation = findConversation(hash[1]);
    if (conversation) {
      await openConversation(conversation.id, { focus: false });
      return;
    }
  }
  closeChat();
}

function showAuth({ message = '', clearForm = true } = {}) {
  if (state.socket) {
    state.socket.disconnect();
    state.socket = null;
  }
  closeAllModals();
  closeContextMenu();
  closeLightbox();
  dom.emojiPicker.hidden = true;
  clearPendingFile();
  for (const timer of state.typingTimers.values()) clearTimeout(timer);
  for (const timer of state.typingStopTimers.values()) clearTimeout(timer);
  state.typingTimers.clear();
  state.typingStopTimers.clear();
  state.typing.clear();
  state.typingSent.clear();

  state.user = null;
  state.conversations = [];
  state.activeId = null;
  state.activeConversation = null;
  state.messages.clear();
  state.loaded.clear();
  state.loadingMessages.clear();
  state.hasMore.clear();
  state.oldestSeq.clear();
  state.lastMarkedRead.clear();
  state.drafts.clear();
  state.search = '';
  state.usersCache = null;
  state.sendQueues.clear();
  cancelVoiceRecording();
  state.connected = false;

  dom.mainScreen.hidden = true;
  dom.authScreen.hidden = false;
  dom.mainScreen.classList.remove('chat-active');
  dom.chatView.hidden = true;
  dom.emptyState.hidden = false;
  dom.conversationSearch.value = '';
  dom.conversationList.replaceChildren();
  dom.messagesList.replaceChildren();
  dom.loadOlder.hidden = true;
  dom.chatTitle.textContent = '—';
  dom.chatStatus.textContent = '—';
  dom.messageInput.value = '';
  autoResizeComposer();
  updateComposerState();
  setConnection('offline');
  document.title = 'N2N Chat';
  clearHash();
  setAuthMode('login');
  if (clearForm) {
    dom.authUsername.value = '';
    dom.authDisplayName.value = '';
    dom.authPassword.value = '';
    dom.authSubmit.disabled = false;
  }
  if (message) showAuthError(message);
  setTimeout(() => {
    if (window.innerWidth > 860) dom.authUsername.focus();
  }, 80);
}

function onUnauthorized() {
  if (state.unauthorizedHandled) return;
  if (!dom.authScreen.hidden && !state.user) return;
  state.unauthorizedHandled = true;
  showAuth({ message: 'Session expired. Please sign in again.', clearForm: false });
}

async function bootstrap() {
  let message = '';
  try {
    const data = await api.get('/api/auth/me');
    if (data?.user) {
      state.user = data.user;
      await enterApp();
      return;
    }
  } catch (error) {
    if (error.status !== 401) {
      message = 'Could not reach the server. Check that the server and database are running.';
    }
  } finally {
    setTimeout(() => dom.boot.classList.add('is-hidden'), 180);
    setTimeout(() => dom.boot.remove(), 750);
  }
  showAuth({ message });
}

/* ==========================================================================
   Connection, socket and logout
   ========================================================================== */

function setConnection(status) {
  const value = status === 'online' || status === 'connecting' ? status : 'offline';
  state.connected = value === 'online';
  document.documentElement.dataset.connection = value;
}

function connectSocket() {
  if (typeof window.io !== 'function') {
    setConnection('offline');
    toast('Could not load the live connection. Reload the page.', 'error', 5000);
    return;
  }
  if (state.socket) {
    state.socket.disconnect();
    state.socket = null;
  }
  const socket = window.io({
    withCredentials: true,
    transports: ['websocket', 'polling']
  });
  state.socket = socket;

  socket.on('connect', async () => {
    setConnection('online');
    if (!state.user) return;
    await loadConversations({ quiet: true });
    if (state.activeId && state.loaded.has(state.activeId)) {
      await loadMessages(state.activeId, { silent: true, scroll: false });
    }
  });
  socket.on('disconnect', () => setConnection('offline'));
  socket.on('connect_error', () => setConnection('offline'));
  socket.on('message:new', handleNewMessage);
  socket.on('message:deleted', handleDeleted);
  socket.on('message:reaction', handleReaction);
  socket.on('conversation:read', handleRead);
  socket.on('typing', handleTyping);
  socket.on('presence:update', handlePresence);
  socket.on('user:updated', handleUserUpdated);
  socket.on('conversation:new', () => loadConversations({ quiet: true }));
  socket.on('conversation:updated', handleConversationUpdated);
  socket.on('conversation:removed', handleConversationRemoved);
}

async function logout() {
  const confirmed = await confirmAction({
    title: 'Sign out',
    message: 'Do you want to end your session on this device?',
    confirmText: 'Sign out',
    danger: true
  });
  if (!confirmed) return;
  try {
    await api.post('/api/auth/logout');
  } catch {
    // The local session is cleared by reloading.
  }
  state.socket?.disconnect();
  location.reload();
}

/* ==========================================================================
   Notifications
   ========================================================================== */

function updateNotificationState() {
  state.notificationPermission =
    typeof window.Notification === 'function' ? window.Notification.permission : 'unsupported';
  updateNotificationButton();
}

function updateNotificationButton() {
  if (!dom.notificationsBtn) return;
  const permission = state.notificationPermission;
  if (permission === 'granted') {
    setIcon(dom.notificationsBtn, 'bell');
    dom.notificationsBtn.title = 'Notifications enabled';
    dom.notificationsBtn.setAttribute('aria-label', 'Notifications enabled');
  } else if (permission === 'denied') {
    setIcon(dom.notificationsBtn, 'bell-off');
    dom.notificationsBtn.title = 'Notifications blocked by the browser';
    dom.notificationsBtn.setAttribute('aria-label', 'Notifications blocked by the browser');
  } else {
    setIcon(dom.notificationsBtn, 'bell');
    dom.notificationsBtn.title = 'Enable notifications';
    dom.notificationsBtn.setAttribute('aria-label', 'Enable notifications');
  }
}

async function requestNotifications() {
  if (state.notificationPermission === 'unsupported') {
    toast('Your browser does not support desktop notifications.', 'error');
    return;
  }
  if (state.notificationPermission === 'granted') {
    toast('Notifications are already enabled.', 'info');
    return;
  }
  if (state.notificationPermission === 'denied') {
    toast('Notifications are blocked. Enable them in your browser settings.', 'error', 4500);
    return;
  }
  try {
    const permission = await window.Notification.requestPermission();
    state.notificationPermission = permission;
    updateNotificationButton();
    toast(permission === 'granted' ? 'Notifications enabled.' : 'Notifications were not enabled.', permission === 'granted' ? 'success' : 'info');
  } catch {
    toast('Could not request notification permission.', 'error');
  }
}

function maybeNotify(message, conversation) {
  if (state.notificationPermission !== 'granted') return;
  if (!document.hidden) return;
  if (isMuted(message.conversationId)) return;
  if (message.type === 'system') return;
  const body = message.text || mediaPreviewFor(message)?.label || 'New message';
  const title = conversation?.isGroup
    ? `${message.sender?.displayName || 'Member'} in ${conversation.title}`
    : message.sender?.displayName || 'New message';
  try {
    const notification = new window.Notification(title, {
      body,
      icon: '/assets/icon.svg',
      badge: '/assets/icon.svg',
      tag: message.id
    });
    notification.onclick = () => {
      window.focus();
      if (message.conversationId) openConversation(message.conversationId);
      notification.close();
    };
  } catch {
    // Some mobile browsers only allow notifications through a service worker.
  }
}

/* ==========================================================================
   Conversations
   ========================================================================== */

function findConversation(id) {
  return state.conversations.find((conversation) => conversation.id === id) || null;
}

function sortConversations() {
  state.conversations.sort((a, b) => {
    const aTime = safeDate(a.lastMessageAt)?.getTime() || 0;
    const bTime = safeDate(b.lastMessageAt)?.getTime() || 0;
    return bTime - aTime;
  });
}

const MEDIA_PREVIEWS = {
  image: { icon: 'camera', label: 'Photo' },
  audio: { icon: 'mic', label: 'Voice message' },
  video: { icon: 'video', label: 'Video' },
  file: { icon: 'file', label: 'File' }
};

function mediaPreviewFor(message) {
  if (!message || message.type === 'system' || message.type === 'text') return null;
  return MEDIA_PREVIEWS[message.type] || null;
}

function previewFromMessage(message) {
  const media = mediaPreviewFor(message);
  let text = message.text || '';
  if (message.deleted) text = 'Message deleted';
  else if (!text && media) text = media.label;
  return {
    id: message.id,
    type: message.type,
    text,
    duration: Number(message.attachment?.duration || 0) || null,
    createdAt: message.createdAt,
    senderId: message.sender?.id || null,
    senderName: message.sender?.displayName || null
  };
}

function setHash(conversationId) {
  try {
    history.replaceState(null, '', `#c/${conversationId}`);
  } catch {
    // Hash updates are optional.
  }
}

function clearHash() {
  try {
    history.replaceState(null, '', `${location.pathname}${location.search}`);
  } catch {
    // Hash updates are optional.
  }
}

async function loadConversations({ quiet = false } = {}) {
  try {
    const data = await api.get('/api/conversations');
    state.conversations = Array.isArray(data?.conversations) ? data.conversations : [];
    sortConversations();

    if (state.activeId) {
      const summary = findConversation(state.activeId);
      if (!summary) {
        closeChat();
        return;
      }
      if (state.activeConversation) {
        state.activeConversation.title = summary.title;
        state.activeConversation.avatarColor = summary.avatarColor;
        state.activeConversation.avatarUrl = summary.avatarUrl;
        state.activeConversation.online = summary.online;
        state.activeConversation.lastSeen = summary.lastSeen;
        state.activeConversation.memberCount = summary.memberCount;
        state.activeConversation.myRole = summary.myRole;
        state.activeConversation.myRestricted = summary.myRestricted;
        state.activeConversation.otherUserId = summary.otherUserId;
        if (Array.isArray(state.activeConversation.members) && summary.otherUserId) {
          const other = state.activeConversation.members.find((member) => member.id === summary.otherUserId);
          if (other) {
            other.online = summary.online;
            other.lastSeen = summary.lastSeen;
            other.avatarUrl = summary.avatarUrl;
            other.avatarColor = summary.avatarColor;
            other.displayName = summary.title;
          }
        }
        renderChatHeader();
      }
    }
    renderConversations();
  } catch (error) {
    if (!quiet) toast(error.message || 'Could not load conversations.', 'error');
  }
}

function conversationMatchesSearch(conversation, query) {
  if (!query) return true;
  const values = [
    conversation.title,
    conversation.username,
    conversation.lastMessage?.text
  ];
  return values.some((value) => String(value || '').toLowerCase().includes(query));
}

function buildConversationItem(conversation) {
  const item = el('button', 'conversation-item');
  item.type = 'button';
  item.dataset.id = conversation.id;
  item.setAttribute('aria-label', conversation.title);
  if (conversation.id === state.activeId) {
    item.classList.add('active');
    item.setAttribute('aria-current', 'true');
  }
  if (conversation.unread > 0) item.classList.add('unread');

  const avatar = makeAvatar({
    name: conversation.title,
    color: conversation.avatarColor,
    avatarUrl: conversation.avatarUrl,
    group: conversation.isGroup,
    online: !conversation.isGroup && conversation.online
  });
  item.append(avatar);

  const body = el('div', 'convo-body');
  const top = el('div', 'convo-top');
  const name = el('span', 'convo-name', conversation.title);
  const time = el('span', 'convo-time', formatListTime(conversation.lastMessageAt));
  top.append(name, time);

  const preview = el('div', 'convo-preview');
  const typing = state.typing.get(conversation.id);
  let previewText = '';
  let previewIcon = null;
  if (typing) {
    previewText = `${typing.displayName} is typing...`;
    preview.classList.add('typing');
  } else if (conversation.lastMessage) {
    const last = conversation.lastMessage;
    const media = mediaPreviewFor(last);
    let text = last.text || '';
    if (last.type === 'deleted') text = 'Message deleted';
    else if (!text && media) text = media.label;
    if (media) previewIcon = media.icon;
    if (last.type === 'audio' && last.duration) {
      text = `${text || media?.label || 'Voice message'} · ${formatDuration(last.duration)}`;
    }
    if (last.type === 'system') {
      previewText = text;
    } else if (last.senderId === state.user?.id) {
      previewText = `You: ${text}`;
    } else if (conversation.isGroup && last.senderName) {
      previewText = `${last.senderName}: ${text}`;
    } else {
      previewText = text;
    }
  } else {
    previewText = 'No messages yet';
  }
  if (previewIcon) preview.append(svgIcon(previewIcon, 'preview-media-icon icon'));
  preview.append(el('span', 'convo-preview-text', previewText));
  if (
    !typing &&
    conversation.lastMessage &&
    conversation.lastMessage.senderId === state.user?.id &&
    conversation.lastMessage.type !== 'system'
  ) {
    preview.append(svgIcon('checks', 'preview-check icon'));
  }

  const meta = el('div', 'convo-meta');
  meta.append(time);
  if (conversation.unread > 0) {
    meta.append(el('span', 'badge', conversation.unread > 99 ? '99+' : String(conversation.unread)));
  }

  body.append(top, preview);
  item.append(body, meta);
  item.addEventListener('click', () => openConversation(conversation.id));
  return item;
}

function renderConversations() {
  const query = state.search.trim().toLowerCase();
  const filtered = state.conversations.filter((conversation) =>
    conversationMatchesSearch(conversation, query)
  );
  const fragment = document.createDocumentFragment();

  if (!filtered.length) {
    const empty = el('div', 'conversation-empty');
    empty.append(svgIcon('message'));
    if (query) {
      empty.append(el('strong', '', 'No results'));
      empty.append(el('p', '', 'Try another search term or start a new chat.'));
    } else {
      empty.append(el('strong', '', 'No conversations yet'));
      empty.append(el('p', '', 'Start a direct chat or create a group to connect with your team.'));
      const button = el('button', 'btn btn-primary', 'New chat');
      button.type = 'button';
      button.style.marginTop = '14px';
      button.append(svgIcon('plus'));
      button.addEventListener('click', openNewChat);
      empty.append(button);
    }
    fragment.append(empty);
  } else {
    for (const conversation of filtered) {
      fragment.append(buildConversationItem(conversation));
    }
  }

  dom.conversationList.replaceChildren(fragment);
  const total = state.conversations.reduce((sum, conversation) => sum + (conversation.unread || 0), 0);
  document.title = total > 0 ? `(${total}) N2N Chat` : 'N2N Chat';
}

async function openConversation(conversationId, { focus = true } = {}) {
  const conversation = findConversation(conversationId);
  if (!conversation) return;
  const previousId = state.activeId;
  const switched = previousId !== conversationId;

  if (switched) {
    stopTyping();
    cancelVoiceRecording();
    clearPendingFile();
  }

  state.activeId = conversationId;
  dom.mainScreen.classList.add('chat-active');
  dom.emptyState.hidden = true;
  dom.chatView.hidden = false;
  dom.emojiPicker.hidden = true;

  if (switched) {
    state.activeConversation = null;
    dom.messagesList.replaceChildren();
    dom.loadOlder.hidden = true;
    dom.typingIndicator.hidden = true;
    dom.messageInput.value = state.drafts.get(conversationId) || '';
    autoResizeComposer();
    updateComposerState();
  }

  renderConversations();
  renderChatHeader();
  setHash(conversationId);

  if (!state.loaded.has(conversationId)) {
    await loadMessages(conversationId, { replace: true });
  } else {
    renderMessages(conversationId);
    if (switched) scrollToBottom();
  }

  if (state.activeId !== conversationId) return;

  try {
    const data = await api.get(`/api/conversations/${conversationId}`);
    if (state.activeId !== conversationId) return;
    state.activeConversation = data.conversation;
    renderChatHeader();
  } catch (error) {
    if (state.activeId !== conversationId) return;
    if (error.status === 403 || error.status === 404) {
      toast(error.message || 'Could not open the conversation.', 'error');
      closeChat();
      return;
    }
  }

  markRead(conversationId, lastRealSeq(conversationId));
  if (focus && switched && window.innerWidth > 860) {
    setTimeout(() => dom.messageInput.focus(), 90);
  }
}

function closeChat() {
  stopTyping();
  cancelVoiceRecording();
  state.activeId = null;
  state.activeConversation = null;
  dom.mainScreen.classList.remove('chat-active');
  dom.chatView.hidden = true;
  dom.emptyState.hidden = false;
  dom.emojiPicker.hidden = true;
  dom.typingIndicator.hidden = true;
  dom.loadOlder.hidden = true;
  updateComposerState();
  applyConversationPermissions();
  clearHash();
  renderConversations();
}

async function loadMessages(conversationId, { beforeSeq = null, replace = false, silent = false, scroll = true } = {}) {
  if (state.loadingMessages.has(conversationId)) return null;
  state.loadingMessages.add(conversationId);
  const firstLoad = !state.loaded.has(conversationId);
  try {
    const params = new URLSearchParams({ limit: '50' });
    if (beforeSeq) params.set('beforeSeq', String(beforeSeq));
    const data = await api.get(`/api/conversations/${conversationId}/messages?${params}`);
    const incoming = Array.isArray(data?.messages) ? data.messages : [];
    let list = state.messages.get(conversationId) || [];

    if (replace || firstLoad) {
      list = incoming;
    } else {
      const byId = new Map();
      for (const message of [...list, ...incoming]) byId.set(message.id, message);
      list = [...byId.values()];
    }
    list.sort(compareMessages);
    state.messages.set(conversationId, list);
    state.loaded.add(conversationId);
    state.oldestSeq.set(conversationId, list.length ? Number(list[0].seq) : null);
    if (replace || firstLoad || beforeSeq) {
      state.hasMore.set(conversationId, Boolean(data?.hasMore));
    }

    if (state.activeId === conversationId) {
      renderMessages(conversationId);
      if (scroll && !beforeSeq) scrollToBottom();
    }
    return data;
  } catch (error) {
    if (!silent) toast(error.message || 'Could not load messages.', 'error');
    if (error.status === 403 || error.status === 404) {
      if (state.activeId === conversationId) closeChat();
    }
    return null;
  } finally {
    state.loadingMessages.delete(conversationId);
  }
}

function buildTicks(message) {
  if (message.pending) return svgIcon('clock', 'ticks');
  const receipts = (message.receipts || []).filter((receipt) => receipt.userId !== state.user?.id);
  const allRead = receipts.length > 0 && receipts.every((receipt) => Boolean(receipt.readAt));
  const anyDelivered = receipts.some((receipt) => receipt.deliveredAt || receipt.readAt);
  const ticks = svgIcon(allRead || anyDelivered ? 'checks' : 'check', 'ticks');
  if (allRead) ticks.classList.add('read');
  return ticks;
}

function buildVoiceMessage(message) {
  const attachment = message.attachment;
  const wrap = el('div', 'voice-message');
  const play = el('button', 'voice-play');
  play.type = 'button';
  play.title = 'Play';
  play.setAttribute('aria-label', 'Play voice message');
  play.append(svgIcon('play'));

  const body = el('div', 'voice-body');
  const bar = el('div', 'voice-bar');
  bar.setAttribute('role', 'slider');
  bar.setAttribute('aria-label', 'Voice message progress bar');
  bar.tabIndex = 0;
  const wave = el('div', 'voice-wave');
  const bars = [];
  let seed = 0;
  for (const character of String(message.id || 'voice')) {
    seed = (seed * 31 + character.charCodeAt(0)) % 100000;
  }
  const random = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  for (let index = 0; index < 34; index += 1) {
    const line = el('span', 'voice-wave-bar');
    line.style.height = `${Math.round(26 + random() * 74)}%`;
    bars.push(line);
    wave.append(line);
  }
  bar.append(wave);
  const time = el('div', 'voice-time');
  const current = el('span', 'voice-current', '0:00');
  const total = el('span', 'voice-total', '--:--');
  time.append(current, total);
  body.append(bar, time);
  wrap.append(play, body);

  const audio = el('audio', 'voice-audio');
  audio.preload = 'metadata';
  audio.src = attachment.url;
  wrap.append(audio);

  let duration = Number(attachment.duration || 0) / 1000;
  if (!Number.isFinite(duration) || duration <= 0) duration = 0;

  const paint = () => {
    const totalSeconds = duration || (Number.isFinite(audio.duration) ? audio.duration : 0);
    const position = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    const ratio = totalSeconds > 0 ? Math.min(1, Math.max(0, position / totalSeconds)) : 0;
    const played = Math.round(ratio * bars.length);
    for (let index = 0; index < bars.length; index += 1) {
      bars[index].classList.toggle('on', index < played);
    }
    current.textContent = formatDuration(position * 1000);
    total.textContent = totalSeconds > 0 ? formatDuration(totalSeconds * 1000) : '--:--';
  };

  const setPlaying = (playing) => {
    setIcon(play, playing ? 'pause' : 'play');
    play.title = playing ? 'Pause' : 'Play';
    play.setAttribute('aria-label', playing ? 'Pause' : 'Play voice message');
  };

  const syncDuration = () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) duration = audio.duration;
    paint();
  };

  audio.addEventListener('loadedmetadata', syncDuration);
  audio.addEventListener('durationchange', syncDuration);
  audio.addEventListener('timeupdate', paint);
  audio.addEventListener('play', () => setPlaying(true));
  audio.addEventListener('pause', () => setPlaying(false));
  audio.addEventListener('ended', () => {
    setPlaying(false);
    audio.currentTime = 0;
    paint();
  });

  play.addEventListener('click', () => {
    if (!audio.paused) {
      audio.pause();
      return;
    }
    const promise = audio.play();
    if (promise?.catch) {
      promise.catch(() => toast('Could not play the voice message.', 'error'));
    }
  });

  bar.addEventListener('click', (event) => {
    const rect = bar.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const totalSeconds = duration || (Number.isFinite(audio.duration) ? audio.duration : 0);
    if (!totalSeconds) return;
    const rtl = document.documentElement.dir === 'rtl';
    const value = rtl ? 1 - ratio : ratio;
    try {
      audio.currentTime = Math.min(totalSeconds, Math.max(0, value * totalSeconds));
    } catch {
      // Ignore seeking errors on unsupported media.
    }
    paint();
  });

  bar.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const totalSeconds = duration || (Number.isFinite(audio.duration) ? audio.duration : 0);
    if (!totalSeconds) return;
    const step = (event.key === 'ArrowRight' ? 1 : -1) * 5;
    try {
      audio.currentTime = Math.min(totalSeconds, Math.max(0, audio.currentTime + step));
    } catch {
      // Ignore seeking errors on unsupported media.
    }
    paint();
  });

  paint();
  return wrap;
}

function appendAttachment(bubble, message) {
  const attachment = message.attachment;
  if (!attachment) return;
  if (message.type === 'image' || isImageType(attachment.mime)) {
    const image = el('img', 'message-image');
    image.src = attachment.url;
    image.alt = attachment.name || 'Photo';
    image.loading = 'lazy';
    image.addEventListener('click', () => openLightbox(attachment.url, attachment.name || 'Photo'));
    image.addEventListener('load', () => keepBottomForMedia(message.conversationId), { once: true });
    bubble.append(image);
    return;
  }
  if (message.type === 'audio' || isAudioType(attachment.mime)) {
    bubble.append(buildVoiceMessage(message));
    return;
  }
  if (message.type === 'video' || isVideoType(attachment.mime)) {
    const video = el('video', 'message-video');
    video.controls = true;
    video.preload = 'metadata';
    video.src = attachment.url;
    video.addEventListener('loadedmetadata', () => keepBottomForMedia(message.conversationId), { once: true });
    bubble.append(video);
    return;
  }
  const link = el('a', 'file-card');
  link.href = attachment.downloadUrl || attachment.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  if (attachment.downloadUrl) link.setAttribute('download', attachment.name || 'file');
  const icon = el('span', 'file-icon');
  icon.append(svgIcon('file'));
  const info = el('div', 'file-info');
  info.append(el('span', 'file-name', attachment.name || 'File'));
  info.append(el('span', 'file-size', formatBytes(attachment.size)));
  link.append(icon, info);
  bubble.append(link);
}

function buildMessageRow(message, conversation, nextMessage, lastSenderId) {
  const own = message.sender?.id === state.user?.id;
  const key = dayKey(message.createdAt);
  const showAvatar =
    Boolean(conversation?.isGroup) && !own && lastSenderId !== message.sender?.id;
  const hasTail =
    !nextMessage ||
    nextMessage.type === 'system' ||
    dayKey(nextMessage.createdAt) !== key ||
    nextMessage.sender?.id !== message.sender?.id;

  const row = el('div', `message-row ${own ? 'out' : 'in'}`);
  if (showAvatar) row.classList.add('has-avatar');

  if (conversation?.isGroup && !own) {
    if (showAvatar) {
      row.append(makeAvatar({
        name: message.sender?.displayName,
        color: message.sender?.avatarColor,
        avatarUrl: message.sender?.avatarUrl,
        size: 'message-avatar'
      }));
    } else {
      row.append(el('span', 'message-avatar-spacer'));
    }
  }

  const stack = el('div', 'message-stack');
  if (conversation?.isGroup && !own && showAvatar) {
    const sender = el('span', 'message-sender', message.sender?.displayName || '');
    sender.style.setProperty('--avatar-color', message.sender?.avatarColor || '#00a884');
    stack.append(sender);
  }

  const bubble = el('div', 'message-bubble');
  if (hasTail) bubble.classList.add('has-tail');
  if (message.deleted) bubble.classList.add('deleted');
  if (message.pending) bubble.classList.add('pending');
  if (message.failed) bubble.classList.add('failed');

  if (!message.deleted) appendAttachment(bubble, message);

  if (message.deleted) {
    const deleted = el('div', 'message-text deleted-text', 'This message was deleted');
    bubble.append(deleted);
  } else if (message.text) {
    const text = el('div', 'message-text');
    appendRichText(text, message.text);
    bubble.append(text);
  }

  const meta = el('div', 'message-meta');
  meta.append(el('span', 'message-time', formatTime(message.createdAt)));
  if (own) {
    if (message.failed) {
      meta.append(el('span', 'message-status-error', 'Failed to send'));
      const retry = el('button', 'retry-btn', 'Retry');
      retry.type = 'button';
      retry.addEventListener('click', (event) => {
        event.stopPropagation();
        enqueueTransmit(message);
      });
      meta.append(retry);
    } else {
      meta.append(buildTicks(message));
    }
  }
  bubble.append(meta);

  const canOpenMenu = !message.deleted && !message.pending && !message.failed;
  if (canOpenMenu) {
    const actions = el('div', 'message-actions');
    const menuButton = iconButton('more', 'Message options', 'message-menu-btn');
    menuButton.addEventListener('click', (event) => {
      event.stopPropagation();
      openMessageMenu(menuButton, message);
    });
    actions.append(menuButton);
    bubble.append(actions);
    bubble.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      openMessageMenu(bubble, message);
    });
  }

  stack.append(bubble);

  if (Array.isArray(message.reactions) && message.reactions.length) {
    const reactions = el('div', 'message-reactions');
    for (const reaction of message.reactions) {
      const chip = el('button', `reaction-chip${reaction.me ? ' me' : ''}`);
      chip.type = 'button';
      chip.title = reaction.me ? 'Remove reaction' : 'React';
      chip.append(document.createTextNode(reaction.emoji));
      if (reaction.count > 1) chip.append(el('b', '', String(reaction.count)));
      chip.addEventListener('click', () => toggleReaction(message, reaction.emoji));
      reactions.append(chip);
    }
    stack.append(reactions);
  }

  row.append(stack);
  return row;
}

function renderMessages(conversationId) {
  if (state.activeId !== conversationId) return;
  const scroller = dom.messagesScroll;
  const wasNearBottom = isNearBottom();
  const previousTop = scroller.scrollTop;
  const conversation = state.activeConversation || findConversation(conversationId);
  const list = state.messages.get(conversationId) || [];
  const fragment = document.createDocumentFragment();

  if (!list.length) {
    fragment.append(el('div', 'system-message', 'No messages yet. Write the first message.'));
  } else {
    let currentDay = '';
    let lastSenderId = null;
    for (let index = 0; index < list.length; index += 1) {
      const message = list[index];
      const key = dayKey(message.createdAt);
      if (key !== currentDay) {
        fragment.append(el('div', 'date-divider', formatDateLabel(message.createdAt)));
        currentDay = key;
        lastSenderId = null;
      }
      if (message.type === 'system') {
        fragment.append(el('div', 'system-message', message.text || ''));
        lastSenderId = null;
        continue;
      }
      const row = buildMessageRow(message, conversation, list[index + 1], lastSenderId);
      fragment.append(row);
      lastSenderId = message.sender?.id || null;
    }
  }

  dom.messagesList.replaceChildren(fragment);
  dom.loadOlder.hidden = !(state.hasMore.get(conversationId) && list.length);
  updateTypingIndicator();

  if (wasNearBottom) {
    scrollToBottom();
  } else {
    scroller.scrollTop = previousTop;
  }
}

function isNearBottom() {
  const scroller = dom.messagesScroll;
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 170;
}

function scrollToBottom() {
  const scroller = dom.messagesScroll;
  requestAnimationFrame(() => {
    scroller.scrollTop = scroller.scrollHeight;
  });
}

function keepBottomForMedia(conversationId) {
  if (state.activeId !== conversationId) return;
  const scroller = dom.messagesScroll;
  const distance = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  if (distance < 520) scrollToBottom();
}

function lastRealSeq(conversationId) {
  const list = state.messages.get(conversationId) || [];
  let max = 0;
  for (const message of list) {
    if (!message._local && Number(message.seq) > max) max = Number(message.seq);
  }
  return max;
}

async function markRead(conversationId, seq) {
  if (!seq || !state.user) return;
  if ((state.lastMarkedRead.get(conversationId) || 0) >= seq) return;
  state.lastMarkedRead.set(conversationId, seq);
  const conversation = findConversation(conversationId);
  if (conversation) {
    conversation.unread = 0;
    renderConversations();
  }
  try {
    await api.post(`/api/conversations/${conversationId}/read`, { seq });
  } catch (error) {
    if (state.lastMarkedRead.get(conversationId) === seq) {
      state.lastMarkedRead.delete(conversationId);
    }
    if (error.status === 403 || error.status === 404) {
      state.lastMarkedRead.delete(conversationId);
    }
  }
}

function markActiveRead() {
  if (!state.activeId || document.hidden) return;
  markRead(state.activeId, lastRealSeq(state.activeId));
}

function onMessagesScroll() {
  if (!state.activeId) return;
  if (!isNearBottom()) return;
  clearTimeout(state.scrollReadTimer);
  state.scrollReadTimer = setTimeout(markActiveRead, 220);
}

async function loadOlder() {
  const conversationId = state.activeId;
  if (!conversationId) return;
  const oldest = state.oldestSeq.get(conversationId);
  if (!oldest) return;
  const scroller = dom.messagesScroll;
  const oldHeight = scroller.scrollHeight;
  const oldTop = scroller.scrollTop;
  dom.loadOlder.disabled = true;
  const data = await loadMessages(conversationId, { beforeSeq: oldest, scroll: false });
  if (data) {
    scroller.scrollTop = scroller.scrollHeight - oldHeight + oldTop;
  }
  dom.loadOlder.disabled = false;
}

/* ==========================================================================
   Realtime events
   ========================================================================== */

function mergeMessage(conversationId, message) {
  const list = state.messages.get(conversationId);
  if (!list) return false;
  if (message.clientId) {
    const tempIndex = list.findIndex((item) => item._clientId === message.clientId);
    if (tempIndex >= 0) {
      const temp = list[tempIndex];
      if (temp._tempUrl) URL.revokeObjectURL(temp._tempUrl);
      list.splice(tempIndex, 1);
    }
  }
  const existing = list.findIndex((item) => item.id === message.id);
  if (existing >= 0) list[existing] = message;
  else list.push(message);
  list.sort(compareMessages);
  return true;
}

function removeTemp(conversationId, messageId) {
  const list = state.messages.get(conversationId);
  if (!list) return;
  const index = list.findIndex((message) => message.id === messageId);
  if (index < 0) return;
  const [message] = list.splice(index, 1);
  if (message._tempUrl) URL.revokeObjectURL(message._tempUrl);
}

function handleNewMessage(message) {
  if (!message?.conversationId || !message.sender || !message.id) return;
  const conversationId = message.conversationId;
  const own = message.sender.id === state.user?.id;

  if (state.loaded.has(conversationId)) {
    mergeMessage(conversationId, message);
  }

  let conversation = findConversation(conversationId);
  if (!conversation) {
    loadConversations({ quiet: true });
  }

  conversation = findConversation(conversationId);
  if (conversation) {
    conversation.lastMessage = previewFromMessage(message);
    conversation.lastMessageAt = message.createdAt;
    const activeAndVisible = state.activeId === conversationId && !document.hidden;
    if (!own && !activeAndVisible) {
      conversation.unread = (conversation.unread || 0) + 1;
    }
    sortConversations();
  }

  if (state.activeId === conversationId && state.loaded.has(conversationId)) {
    renderMessages(conversationId);
    if (!document.hidden) {
      markRead(conversationId, lastRealSeq(conversationId));
    }
  }

  clearTyping(conversationId, message.sender.id);
  renderConversations();

  if (!own && (document.hidden || state.activeId !== conversationId)) {
    maybeNotify(message, conversation);
  }
}

function handleRead(payload) {
  if (!payload?.conversationId || !payload.userId) return;
  if (payload.userId === state.user?.id) return;
  const list = state.messages.get(payload.conversationId);
  if (!list) return;
  const now = new Date().toISOString();
  let changed = false;
  for (const message of list) {
    if (message.sender?.id !== state.user?.id) continue;
    if (Number(message.seq) > Number(payload.seq || 0)) continue;
    const receipts = Array.isArray(message.receipts) ? message.receipts : [];
    for (const receipt of receipts) {
      if (receipt.userId !== payload.userId) continue;
      if (!receipt.deliveredAt) {
        receipt.deliveredAt = now;
        changed = true;
      }
      if (!receipt.readAt) {
        receipt.readAt = now;
        changed = true;
      }
    }
  }
  if (changed && state.activeId === payload.conversationId) {
    renderMessages(payload.conversationId);
  }
}

function handleDeleted(payload) {
  if (!payload?.conversationId || !payload.messageId) return;
  const list = state.messages.get(payload.conversationId);
  let changed = false;
  if (list) {
    const message = list.find((item) => item.id === payload.messageId);
    if (message) {
      message.deleted = true;
      message.deletedAt = payload.deletedAt || new Date().toISOString();
      message.text = null;
      message.attachment = null;
      message.reactions = [];
      message.canDelete = false;
      changed = true;
    }
  }
  const conversation = findConversation(payload.conversationId);
  if (conversation?.lastMessage?.id === payload.messageId) {
    conversation.lastMessage = {
      ...conversation.lastMessage,
      type: 'deleted',
      text: 'Message deleted'
    };
    changed = true;
  }
  if (changed) {
    if (state.activeId === payload.conversationId) renderMessages(payload.conversationId);
    renderConversations();
  }
}

function handleReaction(payload) {
  if (!payload?.conversationId || !payload.messageId) return;
  const list = state.messages.get(payload.conversationId);
  if (!list) return;
  const message = list.find((item) => item.id === payload.messageId);
  if (!message) return;
  message.reactions = Array.isArray(payload.reactions) ? payload.reactions : [];
  if (state.activeId === payload.conversationId) renderMessages(payload.conversationId);
}

function clearTyping(conversationId, userId = null) {
  const keys = [];
  for (const key of state.typingTimers.keys()) {
    if (key.startsWith(`${conversationId}:`)) keys.push(key);
  }
  for (const key of keys) {
    if (!userId || key === `${conversationId}:${userId}`) {
      clearTimeout(state.typingTimers.get(key));
      state.typingTimers.delete(key);
    }
  }
  const current = state.typing.get(conversationId);
  if (current && (!userId || current.userId === userId)) {
    state.typing.delete(conversationId);
  }
  if (state.activeId === conversationId) {
    renderChatHeader();
    updateTypingIndicator();
  }
  renderConversations();
}

function handleTyping(payload) {
  if (!payload?.conversationId || !payload.userId) return;
  if (payload.userId === state.user?.id) return;
  const conversationId = payload.conversationId;
  const key = `${conversationId}:${payload.userId}`;
  clearTimeout(state.typingTimers.get(key));

  if (!payload.typing) {
    clearTyping(conversationId, payload.userId);
    return;
  }

  state.typing.set(conversationId, {
    userId: payload.userId,
    displayName: payload.displayName || 'Someone'
  });
  state.typingTimers.set(
    key,
    setTimeout(() => {
      state.typingTimers.delete(key);
      clearTyping(conversationId, payload.userId);
    }, 4500)
  );

  if (state.activeId === conversationId) {
    renderChatHeader();
    updateTypingIndicator();
  }
  renderConversations();
}

function handlePresence(payload) {
  if (!payload?.userId) return;
  for (const conversation of state.conversations) {
    if (!conversation.isGroup && conversation.otherUserId === payload.userId) {
      conversation.online = Boolean(payload.online);
      conversation.lastSeen = payload.online ? null : payload.lastSeen || null;
    }
  }
  if (state.activeConversation?.otherUserId === payload.userId) {
    state.activeConversation.online = Boolean(payload.online);
    state.activeConversation.lastSeen = payload.online ? null : payload.lastSeen || null;
    const member = state.activeConversation.members?.find((item) => item.id === payload.userId);
    if (member) {
      member.online = Boolean(payload.online);
      member.lastSeen = payload.online ? null : payload.lastSeen || null;
    }
  }
  if (state.usersCache) {
    const user = state.usersCache.find((item) => item.id === payload.userId);
    if (user) {
      user.online = Boolean(payload.online);
      user.lastSeen = payload.online ? null : payload.lastSeen || null;
    }
  }
  renderConversations();
  renderChatHeader();
}

function handleUserUpdated(payload) {
  const user = payload?.user;
  if (!user?.id) return;
  const apply = (target, keys) => {
    if (!target) return;
    for (const key of keys) {
      if (Object.prototype.hasOwnProperty.call(user, key)) target[key] = user[key];
    }
  };

  if (state.user?.id === user.id) {
    apply(state.user, ['username', 'displayName', 'avatarColor', 'avatarUrl', 'about']);
    paintMe();
  }

  for (const conversation of state.conversations) {
    if (conversation.isGroup || conversation.otherUserId !== user.id) continue;
    apply(conversation, ['avatarColor', 'avatarUrl']);
    if (user.displayName) conversation.title = user.displayName;
    if (user.username) conversation.username = user.username;
    if (conversation.lastMessage?.senderId === user.id && user.displayName) {
      conversation.lastMessage.senderName = user.displayName;
    }
  }

  const active = state.activeConversation;
  if (active) {
    if (active.otherUserId === user.id) {
      apply(active, ['avatarColor', 'avatarUrl']);
      if (user.displayName) active.title = user.displayName;
    }
    for (const member of active.members || []) {
      if (member.id === user.id) {
        apply(member, ['username', 'displayName', 'avatarColor', 'avatarUrl', 'about', 'online', 'lastSeen']);
      }
    }
  }

  for (const list of state.messages.values()) {
    for (const message of list) {
      if (message.sender?.id !== user.id) continue;
      apply(message.sender, ['username', 'displayName', 'avatarColor', 'avatarUrl', 'about']);
    }
  }

  if (state.usersCache) {
    const cached = state.usersCache.find((item) => item.id === user.id);
    if (cached) apply(cached, ['username', 'displayName', 'avatarColor', 'avatarUrl', 'about', 'online', 'lastSeen']);
  }

  renderConversations();
  if (state.activeId) {
    renderChatHeader();
    if (state.loaded.has(state.activeId)) renderMessages(state.activeId);
  }
}

async function refreshActiveConversation(conversationId = state.activeId) {
  if (!conversationId) return;
  try {
    const data = await api.get(`/api/conversations/${conversationId}`);
    if (state.activeId !== conversationId) return;
    state.activeConversation = data.conversation;
    renderChatHeader();
  } catch {
    // Keep the current header if the conversation is no longer available.
  }
}

async function handleConversationUpdated(payload) {
  if (!payload?.conversationId) return;
  if (state.activeId === payload.conversationId) {
    await refreshActiveConversation(payload.conversationId);
  }
  await loadConversations({ quiet: true });
}

async function handleConversationRemoved(payload) {
  if (!payload?.conversationId) return;
  if (state.activeId === payload.conversationId) closeChat();
  await loadConversations({ quiet: true });
  if (payload.reason === 'banned') {
    toast('You were banned from this group.', 'error');
  } else if (payload.reason === 'removed') {
    toast('You were removed from this group.', 'info');
  } else {
    toast('The conversation was removed from your list.', 'info');
  }
}

/* ==========================================================================
   Chat header and typing indicator
   ========================================================================== */

function renderChatHeader() {
  const conversation = state.activeConversation || findConversation(state.activeId);
  if (!conversation) return;

  paintAvatar(dom.chatAvatar, {
    name: conversation.title,
    color: conversation.avatarColor,
    avatarUrl: conversation.avatarUrl,
    group: conversation.isGroup,
    online: !conversation.isGroup && conversation.online,
    size: 'avatar-sm'
  });
  dom.chatTitle.textContent = conversation.title;

  const typing = state.typing.get(state.activeId);
  if (typing) {
    dom.chatStatus.textContent = `${typing.displayName} is typing...`;
    dom.chatStatus.classList.add('typing');
  } else {
    dom.chatStatus.classList.remove('typing');
    if (conversation.isGroup) {
      const count = conversation.members?.length || conversation.memberCount || 0;
      const onlineCount = (conversation.members || []).filter(
        (member) => member.online && member.id !== state.user?.id
      ).length;
      dom.chatStatus.textContent = `${count} ${count === 1 ? 'member' : 'members'}${
        onlineCount ? `, ${onlineCount} online` : ''
      }`;
    } else {
      dom.chatStatus.textContent = conversation.online
        ? 'Online now'
        : formatLastSeen(conversation.lastSeen);
    }
  }

  const muted = isMuted(conversation.id);
  setIcon(dom.chatNotificationsBtn, muted ? 'bell-off' : 'bell');
  const muteLabel = muted ? 'Unmute conversation' : 'Mute conversation';
  dom.chatNotificationsBtn.title = muteLabel;
  dom.chatNotificationsBtn.setAttribute('aria-label', muteLabel);
  applyConversationPermissions();
}

function updateTypingIndicator() {
  if (!state.activeId) {
    dom.typingIndicator.hidden = true;
    return;
  }
  const typing = state.typing.get(state.activeId);
  if (!typing) {
    dom.typingIndicator.hidden = true;
    return;
  }
  dom.typingText.textContent = `${typing.displayName} is typing...`;
  dom.typingIndicator.hidden = false;
}

function toggleMute() {
  const conversationId = state.activeId;
  if (!conversationId) return;
  if (state.muted.has(conversationId)) {
    state.muted.delete(conversationId);
    toast('Conversation unmuted.', 'info');
  } else {
    state.muted.add(conversationId);
    toast('Notifications muted for this conversation.', 'info');
  }
  saveMuted();
  renderChatHeader();
}

/* ==========================================================================
   Composer, uploads and sending
   ========================================================================== */

function autoResizeComposer() {
  dom.messageInput.style.height = 'auto';
  dom.messageInput.style.height = `${Math.min(dom.messageInput.scrollHeight, 148)}px`;
}

function updateComposerState() {
  const hasText = dom.messageInput.value.trim().length > 0;
  const hasFile = Boolean(state.pendingFile);
  const restricted = isActiveConversationRestricted();
  dom.sendBtn.disabled =
    restricted || !state.activeId || Boolean(state.recording) || (!hasText && !hasFile);
}

function isActiveConversationRestricted() {
  const conversation = state.activeConversation || findConversation(state.activeId);
  return Boolean(conversation?.isGroup && conversation.myRestricted);
}

function applyConversationPermissions() {
  const restricted = isActiveConversationRestricted();
  dom.composer.classList.toggle('is-restricted', restricted);
  dom.composerNotice.hidden = !restricted;
  dom.composerNotice.textContent = restricted
    ? 'You are restricted in this group by an admin. You cannot send messages or react until the restriction is lifted.'
    : '';
  dom.messageInput.disabled = restricted;
  dom.attachBtn.disabled = restricted;
  dom.voiceBtn.disabled = restricted;
  dom.emojiBtn.disabled = restricted;
  if (restricted) stopTyping();
  updateComposerState();
}

function notifyTyping() {
  const conversationId = state.activeId;
  if (isActiveConversationRestricted()) return;
  if (!conversationId || !state.socket?.connected || !dom.messageInput.value.trim()) return;
  if (!state.typingSent.has(conversationId)) {
    state.socket.emit('typing', { conversationId, typing: true });
    state.typingSent.add(conversationId);
  }
  clearTimeout(state.typingStopTimers.get(conversationId));
  state.typingStopTimers.set(
    conversationId,
    setTimeout(() => {
      state.typingStopTimers.delete(conversationId);
      if (state.typingSent.has(conversationId) && state.socket?.connected) {
        state.socket.emit('typing', { conversationId, typing: false });
      }
      state.typingSent.delete(conversationId);
    }, 2200)
  );
}

function stopTyping() {
  const conversationId = state.activeId;
  if (!conversationId) return;
  clearTimeout(state.typingStopTimers.get(conversationId));
  state.typingStopTimers.delete(conversationId);
  if (state.typingSent.has(conversationId) && state.socket?.connected) {
    state.socket.emit('typing', { conversationId, typing: false });
  }
  state.typingSent.delete(conversationId);
}

function onComposerInput() {
  autoResizeComposer();
  updateComposerState();
  if (!state.activeId) return;
  state.drafts.set(state.activeId, dom.messageInput.value);
  if (dom.messageInput.value.trim()) notifyTyping();
  else stopTyping();
}

function onComposerKeydown(event) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  if (state.recording) return;
  event.preventDefault();
  dom.composer.requestSubmit();
}

function onSendSubmit(event) {
  event.preventDefault();
  sendMessage();
}

function clearPendingFile() {
  if (state.pendingPreviewUrl) {
    URL.revokeObjectURL(state.pendingPreviewUrl);
    state.pendingPreviewUrl = null;
  }
  state.pendingFile = null;
  dom.attachmentPreview.replaceChildren();
  dom.attachmentPreview.hidden = true;
  updateComposerState();
}

function setPendingFile(file) {
  if (state.pendingPreviewUrl) URL.revokeObjectURL(state.pendingPreviewUrl);
  state.pendingPreviewUrl = null;
  state.pendingFile = file;
  if (file && isImageType(file.type)) {
    state.pendingPreviewUrl = URL.createObjectURL(file);
  }
  updateAttachmentPreview();
  updateComposerState();
}

function updateAttachmentPreview() {
  const file = state.pendingFile;
  if (!file) {
    dom.attachmentPreview.replaceChildren();
    dom.attachmentPreview.hidden = true;
    return;
  }
  dom.attachmentPreview.replaceChildren();
  if (state.pendingPreviewUrl) {
    const image = el('img', 'attachment-thumb');
    image.src = state.pendingPreviewUrl;
    image.alt = file.name;
    dom.attachmentPreview.append(image);
  } else {
    const icon = el('span', 'attachment-file-icon');
    icon.append(svgIcon('file'));
    dom.attachmentPreview.append(icon);
  }
  const copy = el('div', 'attachment-copy');
  copy.append(el('span', 'attachment-name', file.name));
  copy.append(el('span', 'attachment-sub', formatBytes(file.size)));
  const remove = iconButton('close', 'Remove attachment', 'attachment-remove');
  remove.addEventListener('click', clearPendingFile);
  dom.attachmentPreview.append(copy, remove);
  dom.attachmentPreview.hidden = false;
}

function onFilePicked(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  event.target.accept = '';
  if (!file) return;
  if (file.size > MAX_UPLOAD_BYTES) {
    toast(`File is too large. The limit is ${formatBytes(MAX_UPLOAD_BYTES)}.`, 'error');
    return;
  }
  setPendingFile(file);
}

function pickRecordingMimeType() {
  if (!window.MediaRecorder?.isTypeSupported) return '';
  for (const type of RECORDING_MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type;
    } catch {
      // Ignore unsupported probes.
    }
  }
  return '';
}

function setRecordingUi(active) {
  state.recordingActive = active;
  dom.composer.classList.toggle('recording', active);
  dom.recordingBar.hidden = !active;
  dom.messageInput.hidden = active;
  dom.voiceBtn.classList.toggle('is-recording', active);
  const label = active ? 'Stop and send recording' : 'Record a voice message';
  dom.voiceBtn.title = label;
  dom.voiceBtn.setAttribute('aria-label', label);
  if (!active) dom.recordingTime.textContent = '0:00';
  updateComposerState();
}

function stopRecordingTracks(recording) {
  for (const track of recording.stream?.getTracks?.() || []) {
    try {
      track.stop();
    } catch {
      // Ignore.
    }
  }
}

function updateRecordingClock() {
  const recording = state.recording;
  if (!recording) return;
  const elapsed = Date.now() - recording.startedAt;
  dom.recordingTime.textContent = formatDuration(elapsed);
  if (elapsed >= MAX_RECORDING_MS && !recording.stopRequested) {
    stopVoiceRecording();
  }
}

async function finalizeRecording(recording) {
  if (!recording || recording.finalized) return;
  recording.finalized = true;
  stopRecordingTracks(recording);
  if (state.recording === recording) state.recording = null;
  if (state.recordingTimer) {
    clearInterval(state.recordingTimer);
    state.recordingTimer = 0;
  }
  setRecordingUi(false);

  if (recording.cancelled) return;
  const elapsed = Date.now() - recording.startedAt;
  const blob = new Blob(recording.chunks, { type: recording.mimeType });
  if (!blob.size) {
    toast('No audio was recorded. Try again.', 'error');
    return;
  }
  if (elapsed < 800) {
    toast('The recording is too short.', 'info');
    return;
  }
  if (recording.conversationId !== state.activeId) {
    toast('Recording cancelled because you switched conversations.', 'info');
    return;
  }

  const baseMime = (recording.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
  const extension = baseMime.includes('ogg') ? 'ogg' : baseMime.includes('mp4') ? 'm4a' : 'webm';
  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const file = new File([blob], `voice-${stamp}.${extension}`, {
    type: baseMime || 'audio/webm',
    lastModified: Date.now()
  });
  if (file.size > MAX_UPLOAD_BYTES) {
    toast(`Recording is too large. The limit is ${formatBytes(MAX_UPLOAD_BYTES)}.`, 'error');
    return;
  }
  await sendMessage({ file, text: '', duration: elapsed });
}

function stopVoiceRecording({ cancel = false } = {}) {
  const recording = state.recording;
  if (!recording || recording.stopRequested) return;
  recording.stopRequested = true;
  recording.cancelled = cancel;
  try {
    if (recording.recorder.state === 'inactive') finalizeRecording(recording);
    else recording.recorder.stop();
  } catch {
    finalizeRecording(recording);
  }
}

function cancelVoiceRecording() {
  if (state.recording) stopVoiceRecording({ cancel: true });
}

async function startVoiceRecording() {
  if (state.recording || state.recordingStarting || !state.activeId) return;
  if (isActiveConversationRestricted()) {
    toast('You cannot record a message because you are restricted in this group.', 'error');
    return;
  }
  if (!window.isSecureContext) {
    toast('Audio recording requires a secure connection (HTTPS). Open the site over HTTPS and try again.', 'error', 6500);
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    toast('Your browser does not support audio recording.', 'error', 5500);
    return;
  }

  state.recordingStarting = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
    const mimeType = pickRecordingMimeType();
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    const recording = {
      recorder,
      stream,
      chunks: [],
      mimeType: recorder.mimeType || mimeType || 'audio/webm',
      startedAt: Date.now(),
      conversationId: state.activeId,
      cancelled: false,
      stopRequested: false,
      finalized: false
    };

    recorder.addEventListener('dataavailable', (event) => {
      if (event.data?.size) recording.chunks.push(event.data);
    });
    recorder.addEventListener('stop', () => finalizeRecording(recording), { once: true });
    recorder.addEventListener('error', () => {
      toast('Recording stopped due to an error.', 'error');
      stopVoiceRecording({ cancel: true });
    });

    state.recording = recording;
    recorder.start(250);
    setRecordingUi(true);
    updateRecordingClock();
    state.recordingTimer = setInterval(updateRecordingClock, 250);
  } catch (error) {
    const denied = error?.name === 'NotAllowedError' || error?.name === 'SecurityError';
    toast(
      denied
        ? 'Microphone permission was denied. Allow access in your browser settings and try again.'
        : 'Could not start the microphone. Check your device or attach an audio file.',
      'error',
      5500
    );
  } finally {
    state.recordingStarting = false;
  }
}

function onVoiceButton() {
  if (state.recording) stopVoiceRecording();
  else startVoiceRecording();
}

function createTempMessage({ conversationId, text, file, clientId, localUrl, duration = 0 }) {
  state.tempSeq += 1;
  return {
    id: `temp-${clientId}`,
    seq: state.tempSeq,
    clientId,
    conversationId,
    sender: {
      id: state.user.id,
      username: state.user.username,
      displayName: state.user.displayName,
      avatarColor: state.user.avatarColor,
      avatarUrl: state.user.avatarUrl,
      about: state.user.about
    },
    type: messageTypeForFile(file),
    text: text || null,
    attachment: file
      ? {
          url: localUrl,
          downloadUrl: localUrl,
          name: file.name,
          mime: file.type,
          size: file.size,
          duration: duration || null,
          local: true
        }
      : null,
    createdAt: new Date().toISOString(),
    editedAt: null,
    deletedAt: null,
    deleted: false,
    canDelete: false,
    receipts: [],
    reactions: [],
    pending: true,
    failed: false,
    _local: true,
    _clientId: clientId,
    _text: text,
    _file: file,
    _tempUrl: localUrl,
    _sending: false
  };
}

async function sendMessage({ file: overrideFile, text: overrideText, duration = 0 } = {}) {
  if (!state.activeId) return;
  if (isActiveConversationRestricted()) {
    toast('You cannot send messages because you are restricted in this group.', 'error');
    return;
  }
  const directFile = overrideFile !== undefined;
  const text = String(overrideText !== undefined ? overrideText : dom.messageInput.value).trim();
  const file = directFile ? overrideFile : state.pendingFile;
  if (!text && !file) return;

  const conversationId = state.activeId;
  const clientId = uid();
  const localUrl = file ? URL.createObjectURL(file) : null;
  const temp = createTempMessage({ conversationId, text, file, clientId, localUrl, duration });

  if (!state.messages.has(conversationId)) state.messages.set(conversationId, []);
  state.messages.get(conversationId).push(temp);
  state.messages.get(conversationId).sort(compareMessages);

  if (!directFile) {
    dom.messageInput.value = '';
    state.drafts.delete(conversationId);
    autoResizeComposer();
    clearPendingFile();
  }
  stopTyping();
  updateComposerState();
  renderMessages(conversationId);
  scrollToBottom();

  enqueueTransmit(temp);
}

function enqueueTransmit(temp) {
  if (!temp) return;
  const conversationId = temp.conversationId;
  const previous = state.sendQueues.get(conversationId) || Promise.resolve();
  const task = previous.catch(() => {}).then(() => transmit(temp));
  state.sendQueues.set(conversationId, task);
  const cleanup = () => {
    if (state.sendQueues.get(conversationId) === task) {
      state.sendQueues.delete(conversationId);
    }
  };
  task.then(cleanup, cleanup);
}

async function transmit(temp) {
  if (!temp || temp._sending) return;
  const conversationId = temp.conversationId;
  temp._sending = true;
  temp.pending = true;
  temp.failed = false;
  if (state.activeId === conversationId) renderMessages(conversationId);

  const form = new FormData();
  form.append('clientId', temp._clientId);
  form.append('body', temp._text || '');
  if (temp._file) form.append('file', temp._file, temp._file.name);
  if (temp.type === 'audio' && temp.attachment?.duration) {
    form.append('duration', String(temp.attachment.duration));
  }

  try {
    const data = await api.postForm(`/api/conversations/${conversationId}/messages`, form);
    const message = data?.message;
    if (!message) throw new Error('Message send confirmation was not received.');
    removeTemp(conversationId, temp.id);
    mergeMessage(conversationId, message);

    let conversation = findConversation(conversationId);
    if (!conversation) {
      await loadConversations({ quiet: true });
      conversation = findConversation(conversationId);
    }
    if (conversation) {
      conversation.lastMessage = previewFromMessage(message);
      conversation.lastMessageAt = message.createdAt;
      sortConversations();
    }

    if (state.activeId === conversationId) {
      renderMessages(conversationId);
      scrollToBottom();
    }
    renderConversations();
  } catch (error) {
    const list = state.messages.get(conversationId);
    const stillThere = list?.some((item) => item.id === temp.id);
    if (!stillThere) return;
    temp.pending = false;
    temp.failed = true;
    temp._sending = false;
    if (state.activeId === conversationId) renderMessages(conversationId);
    toast(error.message || 'Could not send the message. Try again.', 'error', 4200);
  } finally {
    temp._sending = false;
  }
}

/* ==========================================================================
   Emoji picker
   ========================================================================== */

function buildEmojiPicker() {
  const fragment = document.createDocumentFragment();
  for (const emoji of EMOJIS) {
    const button = el('button', '', emoji);
    button.type = 'button';
    button.title = emoji;
    button.setAttribute('aria-label', emoji);
    button.addEventListener('click', () => insertEmoji(emoji));
    fragment.append(button);
  }
  dom.emojiPicker.replaceChildren(fragment);
}

function toggleEmojiPicker() {
  dom.emojiPicker.hidden = !dom.emojiPicker.hidden;
}

function insertEmoji(emoji) {
  const input = dom.messageInput;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.setRangeText(emoji, start, end, 'end');
  input.focus();
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/* ==========================================================================
   Message actions
   ========================================================================== */

function closeContextMenu() {
  if (!dom.contextMenu) return;
  dom.contextMenu.hidden = true;
  dom.contextMenu.replaceChildren();
  if (state.contextCleanup) {
    state.contextCleanup();
    state.contextCleanup = null;
  }
}

function makeContextItem(icon, label, onClick, { danger = false } = {}) {
  const button = el('button', danger ? 'danger' : '');
  button.type = 'button';
  button.append(svgIcon(icon), el('span', '', label));
  button.addEventListener('click', () => {
    closeContextMenu();
    onClick();
  });
  return button;
}

function openMessageMenu(anchor, message) {
  if (!anchor || !message) return;
  closeContextMenu();
  const fragment = document.createDocumentFragment();

  if (!message.deleted) {
    const reactionRow = el('div', 'reaction-row');
    for (const emoji of REACTION_EMOJIS) {
      const button = el('button', '', emoji);
      button.type = 'button';
      button.title = emoji;
      button.setAttribute('aria-label', `React ${emoji}`);
      button.addEventListener('click', () => {
        closeContextMenu();
        toggleReaction(message, emoji);
      });
      reactionRow.append(button);
    }
    fragment.append(reactionRow);
  }

  if (!message.deleted && message.text) {
    fragment.append(makeContextItem('copy', 'Copy text', () => copyMessageText(message.text)));
  }
  if (message.canDelete) {
    fragment.append(
      makeContextItem('trash', 'Delete message', () => deleteMessage(message), { danger: true })
    );
  }
  if (!fragment.childNodes.length) return;

  dom.contextMenu.append(fragment);
  dom.contextMenu.hidden = false;
  const anchorRect = anchor.getBoundingClientRect();
  const menuRect = dom.contextMenu.getBoundingClientRect();
  const left = Math.max(
    8,
    Math.min(anchorRect.left, window.innerWidth - menuRect.width - 8)
  );
  let top = anchorRect.bottom + 6;
  if (top + menuRect.height > window.innerHeight - 8) {
    top = Math.max(8, anchorRect.top - menuRect.height - 6);
  }
  dom.contextMenu.style.left = `${left}px`;
  dom.contextMenu.style.top = `${top}px`;

  const closeOnOutside = (event) => {
    if (dom.contextMenu.contains(event.target)) return;
    closeContextMenu();
  };
  setTimeout(() => {
    document.addEventListener('pointerdown', closeOnOutside, true);
    state.contextCleanup = () => document.removeEventListener('pointerdown', closeOnOutside, true);
  }, 0);
}

async function copyMessageText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Text copied.', 'success');
  } catch {
    const area = el('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    try {
      document.execCommand('copy');
      toast('Text copied.', 'success');
    } catch {
      toast('Could not copy the text.', 'error');
    }
    area.remove();
  }
}

async function deleteMessage(message) {
  if (!message?.id) return;
  const confirmed = await confirmAction({
    title: 'Delete message',
    message: 'This message will be deleted for everyone. Do you want to continue?',
    confirmText: 'Delete',
    danger: true
  });
  if (!confirmed) return;
  try {
    await api.del(`/api/messages/${message.id}`);
    message.deleted = true;
    message.deletedAt = new Date().toISOString();
    message.text = null;
    message.attachment = null;
    message.reactions = [];
    message.canDelete = false;
    const conversation = findConversation(message.conversationId);
    if (conversation?.lastMessage?.id === message.id) {
      conversation.lastMessage = {
        ...conversation.lastMessage,
        type: 'deleted',
        text: 'Message deleted'
      };
    }
    if (state.activeId === message.conversationId) renderMessages(message.conversationId);
    renderConversations();
    toast('Message deleted.', 'success');
  } catch (error) {
    toast(error.message || 'Could not delete the message.', 'error');
  }
}

async function toggleReaction(message, emoji) {
  if (!message || message._local) return;
  try {
    const data = await api.post(`/api/messages/${message.id}/reactions`, { emoji });
    message.reactions = Array.isArray(data?.reactions) ? data.reactions : [];
    if (state.activeId === message.conversationId) renderMessages(message.conversationId);
  } catch (error) {
    toast(error.message || 'Could not update the reaction.', 'error');
  }
}

/* ==========================================================================
   Lightbox and toasts
   ========================================================================== */

function openLightbox(src, alt = '') {
  if (!src) return;
  dom.lightboxImage.src = src;
  dom.lightboxImage.alt = alt;
  dom.lightbox.hidden = false;
}

function closeLightbox() {
  dom.lightbox.hidden = true;
  dom.lightboxImage.removeAttribute('src');
  dom.lightboxImage.alt = '';
}

function toast(message, type = 'info', duration = 3200) {
  if (!message) return;
  while (dom.toastRoot.children.length >= 4) dom.toastRoot.firstElementChild.remove();
  const node = el('div', `toast ${type}`, message);
  dom.toastRoot.append(node);
  setTimeout(() => {
    node.classList.add('is-out');
    setTimeout(() => node.remove(), 220);
  }, duration);
}

/* ==========================================================================
   Modal system
   ========================================================================== */

let modalCounter = 0;

function openModal({ title = '', body, footer = [], className = '', onClose = null }) {
  const overlay = el('div', 'modal-overlay');
  const card = el('div', `modal-card ${className}`.trim());
  const titleId = `modal-title-${(modalCounter += 1)}`;
  const header = el('div', 'modal-header');
  const heading = el('h2', '', title);
  heading.id = titleId;
  const closeButton = iconButton('close', 'Close', 'icon-btn modal-close');
  header.append(heading, closeButton);

  const bodyNode = el('div', 'modal-body');
  if (body) bodyNode.append(body);
  card.append(header, bodyNode);

  const footerNode = el('div', 'modal-footer');
  for (const item of footer) footerNode.append(item);
  if (footer.length) card.append(footerNode);

  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', titleId);
  overlay.append(card);
  dom.modalRoot.append(overlay);

  const previousFocus = document.activeElement;
  let closed = false;
  const entry = {
    overlay,
    card,
    body: bodyNode,
    setTitle(nextTitle) {
      heading.textContent = nextTitle;
    },
    close() {
      if (closed) return;
      closed = true;
      const index = state.modals.indexOf(entry);
      if (index >= 0) state.modals.splice(index, 1);
      overlay.classList.add('is-closing');
      setTimeout(() => overlay.remove(), 160);
      if (typeof onClose === 'function') onClose();
      if (previousFocus instanceof HTMLElement && document.contains(previousFocus)) {
        previousFocus.focus();
      }
    }
  };

  closeButton.addEventListener('click', entry.close);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) entry.close();
  });
  state.modals.push(entry);

  setTimeout(() => {
    const focusTarget = card.querySelector(
      'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), button:not(.modal-close):not([disabled])'
    );
    (focusTarget || closeButton).focus();
  }, 40);

  return entry;
}

function closeAllModals() {
  for (const modal of [...state.modals].reverse()) modal.close();
}

function closeTopModal() {
  const modal = state.modals[state.modals.length - 1];
  if (modal) modal.close();
}

function confirmAction({
  title = 'Confirm',
  message = '',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let modal = null;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      modal?.close();
      resolve(value);
    };
    const cancel = el('button', 'btn btn-ghost', cancelText);
    cancel.type = 'button';
    cancel.addEventListener('click', () => finish(false));
    const confirm = el('button', `btn ${danger ? 'btn-danger' : 'btn-primary'}`, confirmText);
    confirm.type = 'button';
    confirm.addEventListener('click', () => finish(true));
    const content = el('p', 'confirm-text', message);
    modal = openModal({
      title,
      body: content,
      footer: [cancel, confirm],
      className: 'modal-sm',
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }
    });
  });
}

/* ==========================================================================
   Profile
   ========================================================================== */

function refreshOwnIdentity() {
  if (!state.user) return;
  for (const list of state.messages.values()) {
    for (const message of list) {
      if (message.sender?.id === state.user.id) {
        message.sender.displayName = state.user.displayName;
        message.sender.avatarColor = state.user.avatarColor;
        message.sender.avatarUrl = state.user.avatarUrl;
        message.sender.about = state.user.about;
      }
    }
  }
  if (state.activeId) renderMessages(state.activeId);
}

function openProfile() {
  if (!state.user) return;
  let selectedColor = state.user.avatarColor || AVATAR_COLORS[0];
  let avatarAction = 'keep';
  let avatarFile = null;
  let localPreview = null;

  const hero = el('div', 'profile-hero');
  const avatarWrap = el('div', 'profile-avatar-edit');
  const avatar = el('span', 'avatar avatar-xl');
  const editButton = iconButton('camera', 'Change photo', 'avatar-edit-btn');
  const avatarInput = el('input');
  avatarInput.type = 'file';
  avatarInput.accept = 'image/jpeg,image/png,image/webp,image/gif';
  avatarInput.hidden = true;
  avatarWrap.append(avatar, editButton, avatarInput);
  const heroName = el('strong', '', state.user.displayName);
  const heroUsername = el('span', '', `@${state.user.username}`);
  hero.append(avatarWrap, heroName, heroUsername);

  const currentPreview = () =>
    localPreview || (avatarAction === 'remove' ? null : state.user.avatarUrl);

  const paint = () =>
    paintAvatar(avatar, {
      name: heroName.textContent,
      color: selectedColor,
      avatarUrl: currentPreview()
    });
  paint();

  const form = el('div', 'profile-form');

  const photoField = el('div', 'avatar-field');
  photoField.append(el('span', 'color-label', 'Profile photo'));
  const photoActions = el('div', 'avatar-actions');
  const chooseButton = el('button', 'btn btn-soft', 'Choose photo');
  chooseButton.type = 'button';
  const removeButton = el('button', 'btn btn-ghost', 'Remove photo');
  removeButton.type = 'button';
  photoActions.append(chooseButton, removeButton);
  photoField.append(
    photoActions,
    el('small', 'avatar-hint', `JPG, PNG, WebP, or GIF, up to ${formatBytes(MAX_AVATAR_BYTES)}.`)
  );

  const nameLabel = el('label', 'field');
  nameLabel.append(el('span', '', 'Display name'));
  const nameInput = el('input');
  nameInput.type = 'text';
  nameInput.maxLength = 60;
  nameInput.value = state.user.displayName || '';
  nameInput.placeholder = 'Your display name';
  nameLabel.append(nameInput);

  const aboutLabel = el('label', 'field');
  aboutLabel.append(el('span', '', 'About'));
  const aboutInput = el('textarea');
  aboutInput.rows = 3;
  aboutInput.maxLength = 160;
  aboutInput.value = state.user.about || '';
  aboutInput.placeholder = 'Available';
  aboutLabel.append(aboutInput);

  const colorField = el('div', 'color-field');
  colorField.append(el('span', 'color-label', 'Avatar color'));
  const swatches = el('div', 'color-swatches');
  for (const color of AVATAR_COLORS) {
    const swatch = el('button', 'color-swatch');
    swatch.type = 'button';
    swatch.style.setProperty('--swatch', color);
    swatch.setAttribute('aria-label', `Choose color ${color}`);
    if (color === selectedColor) swatch.classList.add('active');
    swatch.addEventListener('click', () => {
      selectedColor = color;
      for (const node of swatches.children) node.classList.toggle('active', node === swatch);
      paint();
    });
    swatches.append(swatch);
  }
  colorField.append(swatches);

  const syncRemoveButton = () => {
    removeButton.hidden = !currentPreview();
  };
  syncRemoveButton();

  const openFileDialog = () => avatarInput.click();
  editButton.addEventListener('click', openFileDialog);
  chooseButton.addEventListener('click', openFileDialog);

  avatarInput.addEventListener('change', () => {
    const file = avatarInput.files?.[0];
    avatarInput.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) {
      toast('Choose a JPG, PNG, WebP, or GIF image.', 'error');
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      toast(`Image is too large. The limit is ${formatBytes(MAX_AVATAR_BYTES)}.`, 'error');
      return;
    }
    if (localPreview) URL.revokeObjectURL(localPreview);
    localPreview = URL.createObjectURL(file);
    avatarFile = file;
    avatarAction = 'upload';
    paint();
    syncRemoveButton();
  });

  removeButton.addEventListener('click', () => {
    if (localPreview) {
      URL.revokeObjectURL(localPreview);
      localPreview = null;
    }
    avatarFile = null;
    avatarAction = state.user.avatarUrl ? 'remove' : 'keep';
    paint();
    syncRemoveButton();
  });

  nameInput.addEventListener('input', () => {
    heroName.textContent = nameInput.value.trim() || state.user.displayName;
    paint();
  });

  form.append(photoField, nameLabel, aboutLabel, colorField);
  const body = el('div', 'profile-content');
  body.append(hero, form);

  const cancel = el('button', 'btn btn-ghost', 'Cancel');
  cancel.type = 'button';
  const save = el('button', 'btn btn-primary', 'Save');
  save.type = 'button';
  const modal = openModal({
    title: 'My profile',
    body,
    footer: [cancel, save],
    onClose: () => {
      if (localPreview) URL.revokeObjectURL(localPreview);
    }
  });
  cancel.addEventListener('click', modal.close);

  save.addEventListener('click', async () => {
    const displayName = nameInput.value.trim();
    if (displayName.length < 2) {
      toast('Display name must be at least 2 characters.', 'error');
      nameInput.focus();
      return;
    }
    save.disabled = true;
    save.textContent = 'Saving...';
    try {
      let user = state.user;
      const data = await api.patch('/api/auth/me', {
        displayName,
        about: aboutInput.value.trim(),
        avatarColor: selectedColor
      });
      if (data?.user) {
        user = { ...user, ...data.user };
        state.user = user;
        paintMe();
      }

      if (avatarAction === 'upload' && avatarFile) {
        const formData = new FormData();
        formData.append('avatar', avatarFile, avatarFile.name || 'avatar');
        const avatarData = await api.postForm('/api/auth/me/avatar', formData);
        if (avatarData?.user) {
          user = { ...user, ...avatarData.user };
          state.user = user;
          paintMe();
        }
      } else if (avatarAction === 'remove' && state.user.avatarUrl) {
        const avatarData = await api.del('/api/auth/me/avatar');
        if (avatarData?.user) {
          user = { ...user, ...avatarData.user };
          state.user = user;
          paintMe();
        }
      }

      refreshOwnIdentity();
      await loadConversations({ quiet: true });
      await refreshActiveConversation();
      modal.close();
      toast('Profile updated.', 'success');
    } catch (error) {
      toast(error.message || 'Could not save the profile.', 'error');
      if (state.user) {
        paintMe();
        refreshOwnIdentity();
      }
    } finally {
      save.disabled = false;
      save.textContent = 'Save';
    }
  });
}

/* ==========================================================================
   New chat and groups
   ========================================================================== */

function buildUserRow(user, onClick, extra = null) {
  const row = el('button', 'user-row');
  row.type = 'button';
  row.append(
    makeAvatar({ name: user.displayName, color: user.avatarColor, avatarUrl: user.avatarUrl, online: user.online })
  );
  const copy = el('span', 'user-copy');
  copy.append(el('strong', '', user.displayName || user.username));
  copy.append(el('small', '', `@${user.username}`));
  row.append(copy);
  if (extra) row.append(extra);
  row.addEventListener('click', () => onClick());
  return row;
}

async function openNewChat() {
  let mode = 'direct';
  let users = state.usersCache || [];
  let loaded = Boolean(state.usersCache);
  let loading = false;
  let query = '';
  const selected = new Map();
  const modalRef = { current: null };

  const tabs = el('div', 'modal-tabs');
  const directTab = el('button', 'modal-tab active', 'Direct chat');
  directTab.type = 'button';
  const groupTab = el('button', 'modal-tab', 'New group');
  groupTab.type = 'button';
  tabs.append(directTab, groupTab);

  const groupForm = el('div', 'group-form');
  groupForm.hidden = true;
  const nameField = el('label', 'field');
  nameField.append(el('span', '', 'Group name'));
  const nameInput = el('input');
  nameInput.type = 'text';
  nameInput.maxLength = 80;
  nameInput.placeholder = 'Example: N2N Team';
  nameField.append(nameInput);
  const selectedCopy = el('small', 'selected-copy', 'No members selected yet');
  const chips = el('div', 'selected-chips');
  groupForm.append(nameField, selectedCopy, chips);

  const searchBox = el('div', 'modal-search');
  searchBox.append(svgIcon('search'));
  const searchInput = el('input');
  searchInput.type = 'search';
  searchInput.placeholder = 'Search for a person';
  searchInput.autocomplete = 'off';
  searchBox.append(searchInput);

  const list = el('div', 'user-list');
  const body = el('div', 'new-chat-content');
  body.append(tabs, groupForm, searchBox, list);

  const cancel = el('button', 'btn btn-ghost', 'Cancel');
  cancel.type = 'button';
  const create = el('button', 'btn btn-primary', 'Create group');
  create.type = 'button';
  create.disabled = true;
  create.hidden = true;

  const modal = openModal({
    title: 'New chat',
    body,
    footer: [cancel, create],
    className: 'modal-wide',
    onClose: () => {
      modalRef.current = null;
    }
  });
  modalRef.current = modal;
  cancel.addEventListener('click', modal.close);

  const renderChips = () => {
    chips.replaceChildren();
    const chosen = [...selected.values()];
    selectedCopy.textContent = chosen.length
      ? `Selected ${chosen.length} ${chosen.length === 1 ? 'member' : 'members'}`
      : 'No members selected yet';
    for (const user of chosen) {
      const chip = el('span', 'selected-chip');
      chip.append(document.createTextNode(user.displayName || user.username));
      const remove = iconButton('close', 'Remove', 'chip-remove');
      remove.addEventListener('click', () => {
        selected.delete(user.id);
        renderChips();
        renderList();
        updateCreate();
      });
      chip.append(remove);
      chips.append(chip);
    }
  };

  const updateCreate = () => {
    create.disabled = !nameInput.value.trim() || selected.size === 0 || loading;
  };

  const renderList = () => {
    list.replaceChildren();
    if (loading) {
      list.append(el('div', 'empty-list', 'Loading users...'));
      return;
    }
    const term = query.trim().toLowerCase();
    const filtered = users.filter((user) => {
      if (!term) return true;
      return `${user.displayName || ''} ${user.username || ''}`.toLowerCase().includes(term);
    });
    if (!filtered.length) {
      list.append(el('div', 'empty-list', loaded ? 'No matching users.' : 'Could not load users.'));
      return;
    }
    for (const user of filtered) {
      if (mode === 'direct') {
        list.append(
          buildUserRow(user, () => startDirectChat(user, modal, modalRef), svgIcon('message', 'row-icon'))
        );
      } else {
        const check = el('span', 'user-check');
        if (selected.has(user.id)) check.append(svgIcon('check'));
        const row = buildUserRow(
          user,
          () => {
            if (selected.has(user.id)) selected.delete(user.id);
            else selected.set(user.id, user);
            renderChips();
            renderList();
            updateCreate();
          },
          check
        );
        if (selected.has(user.id)) row.classList.add('selected');
        list.append(row);
      }
    }
  };

  const setMode = (next) => {
    mode = next;
    directTab.classList.toggle('active', mode === 'direct');
    groupTab.classList.toggle('active', mode === 'group');
    directTab.setAttribute('aria-selected', String(mode === 'direct'));
    groupTab.setAttribute('aria-selected', String(mode === 'group'));
    groupForm.hidden = mode !== 'group';
    create.hidden = mode !== 'group';
    searchInput.placeholder = mode === 'group' ? 'Search to add members' : 'Search for a person';
    renderList();
    updateCreate();
  };

  directTab.addEventListener('click', () => setMode('direct'));
  groupTab.addEventListener('click', () => setMode('group'));
  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    renderList();
  });
  nameInput.addEventListener('input', updateCreate);

  create.addEventListener('click', async () => {
    const name = nameInput.value.trim();
    if (!name || !selected.size) return;
    create.disabled = true;
    create.textContent = 'Creating...';
    try {
      const data = await api.post('/api/conversations/group', {
        name,
        memberIds: [...selected.keys()]
      });
      modal.close();
      await loadConversations({ quiet: true });
      if (data?.conversation?.id) await openConversation(data.conversation.id);
    } catch (error) {
      toast(error.message || 'Could not create the group.', 'error');
      create.disabled = false;
      create.textContent = 'Create group';
    }
  });

  renderChips();
  renderList();
  updateCreate();

  if (!loaded) {
    loading = true;
    renderList();
    updateCreate();
    try {
      const data = await api.get('/api/users');
      users = Array.isArray(data?.users) ? data.users : [];
      state.usersCache = users;
    } catch (error) {
      toast(error.message || 'Could not load users.', 'error');
    } finally {
      loading = false;
      loaded = true;
      renderList();
      updateCreate();
    }
  }
}

async function startDirectChat(user, modal, modalRef) {
  if (!user || modalRef.current !== modal) return;
  try {
    const data = await api.post('/api/conversations/direct', { userId: user.id });
    modal.close();
    await loadConversations({ quiet: true });
    if (data?.conversation?.id) await openConversation(data.conversation.id);
  } catch (error) {
    toast(error.message || 'Could not start the conversation.', 'error');
  }
}

/* ==========================================================================
   Conversation info and members
   ========================================================================== */

function roleLabel(role) {
  if (role === 'owner') return 'Owner';
  if (role === 'admin') return 'Admin';
  return 'Member';
}

function isGroupManager(conversation) {
  return Boolean(conversation?.isGroup && ['owner', 'admin'].includes(conversation.myRole));
}

function canManageGroupMember(conversation, member) {
  if (!isGroupManager(conversation) || !member || member.id === state.user?.id) return false;
  if (member.role === 'owner') return false;
  if (conversation.myRole === 'admin') return member.role === 'member';
  return conversation.myRole === 'owner';
}

async function refreshGroupManagement(conversationId) {
  await loadConversations({ quiet: true });
  if (state.activeId === conversationId) {
    await refreshActiveConversation(conversationId);
  }
  closeChatInfoModals();
  if (state.activeId === conversationId) await openChatInfo();
}

function buildGroupAvatarEditor(conversation) {
  const wrap = el('div', 'profile-avatar-edit group-avatar-edit');
  const avatar = makeAvatar({
    name: conversation.title,
    color: conversation.avatarColor,
    avatarUrl: conversation.avatarUrl,
    group: true,
    size: 'avatar-xl'
  });
  const editButton = iconButton('camera', 'Change group photo', 'avatar-edit-btn');
  const input = el('input');
  input.type = 'file';
  input.accept = 'image/jpeg,image/png,image/webp,image/gif';
  input.hidden = true;
  wrap.append(avatar, editButton, input);

  editButton.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) {
      toast('Choose a JPG, PNG, WebP, or GIF image.', 'error');
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      toast(`Image is too large. The limit is ${formatBytes(MAX_AVATAR_BYTES)}.`, 'error');
      return;
    }
    editButton.disabled = true;
    try {
      const formData = new FormData();
      formData.append('avatar', file, file.name || 'group-avatar');
      const data = await api.postForm(`/api/conversations/${conversation.id}/avatar`, formData);
      if (data?.conversation) state.activeConversation = data.conversation;
      await loadConversations({ quiet: true });
      renderChatHeader();
      closeChatInfoModals();
      toast('Group photo updated.', 'success');
      await openChatInfo();
    } catch (error) {
      toast(error.message || 'Could not update the group photo.', 'error');
      editButton.disabled = false;
    }
  });
  return wrap;
}

function openMemberActions(conversation, member) {
  if (!canManageGroupMember(conversation, member)) return;
  const body = el('div', 'member-actions');
  const cancel = el('button', 'btn btn-ghost', 'Close');
  cancel.type = 'button';
  const modal = openModal({
    title: `Manage ${member.displayName || member.username}`,
    body,
    footer: [cancel],
    className: 'modal-sm'
  });
  cancel.addEventListener('click', modal.close);

  const run = async (action, successMessage) => {
    modal.close();
    try {
      const result = await action();
      if (result === false) return;
      await refreshGroupManagement(conversation.id);
      toast(successMessage, 'success');
    } catch (error) {
      toast(error.message || 'Could not perform the action.', 'error');
    }
  };

  const addAction = (icon, label, action, { danger = false, success } = {}) => {
    const button = el('button', danger ? 'member-action danger' : 'member-action');
    button.type = 'button';
    button.append(svgIcon(icon), el('span', '', label));
    button.addEventListener('click', () => run(action, success || 'Action completed.'));
    body.append(button);
  };

  if (member.role === 'member') {
    addAction(
      'shield',
      'Make group admin',
      async () => {
        const data = await api.patch(`/api/conversations/${conversation.id}/members/${member.id}`, {
          role: 'admin'
        });
        if (data?.conversation) state.activeConversation = data.conversation;
      },
      { success: 'Member is now an admin.' }
    );
  } else if (member.role === 'admin' && conversation.myRole === 'owner') {
    addAction(
      'user',
      'Remove admin role',
      async () => {
        const data = await api.patch(`/api/conversations/${conversation.id}/members/${member.id}`, {
          role: 'member'
        });
        if (data?.conversation) state.activeConversation = data.conversation;
      },
      { success: 'Admin role removed.' }
    );
  }

  addAction(
    member.restricted ? 'bell' : 'bell-off',
    member.restricted ? 'Unrestrict member' : 'Restrict member',
    async () => {
      const data = await api.post(
        `/api/conversations/${conversation.id}/members/${member.id}/restrict`,
        { restricted: !member.restricted }
      );
      if (data?.conversation) state.activeConversation = data.conversation;
    },
    { success: member.restricted ? 'Member unrestricted.' : 'Member restricted.' }
  );

  addAction(
    'lock',
    'Ban member from group',
    async () => {
      const confirmed = await confirmAction({
        title: 'Ban member',
        message: `${member.displayName || member.username} will be removed from the group and blocked from returning until the owner or an admin lifts the ban. Do you want to continue?`,
        confirmText: 'Ban',
        danger: true
      });
      if (!confirmed) return false;
      const data = await api.post(`/api/conversations/${conversation.id}/members/${member.id}/block`);
      if (data?.conversation) state.activeConversation = data.conversation;
    },
    { danger: true, success: 'Member banned from the group.' }
  );

  addAction(
    'trash',
    'Remove member from group',
    async () => {
      const confirmed = await confirmAction({
        title: 'Remove member',
        message: `Do you want to remove ${member.displayName || member.username} from this group?`,
        confirmText: 'Remove',
        danger: true
      });
      if (!confirmed) return false;
      const data = await api.del(`/api/conversations/${conversation.id}/members/${member.id}`);
      if (data?.conversation) state.activeConversation = data.conversation;
    },
    { danger: true, success: 'Member removed from the group.' }
  );
}

function buildMemberRow(member, conversation = null) {
  const row = el('div', 'member-row');
  row.append(
    makeAvatar({
      name: member.displayName,
      color: member.avatarColor,
      avatarUrl: member.avatarUrl,
      online: member.online
    })
  );
  const copy = el('div', 'member-copy');
  copy.append(el('strong', '', member.displayName || member.username));
  const details = [`@${member.username}`];
  if (member.role && member.role !== 'member') details.push(roleLabel(member.role));
  copy.append(el('small', '', details.join(' · ')));
  const badges = el('span', 'member-badges');
  if (member.role && member.role !== 'member') {
    badges.append(el('span', 'role-badge', roleLabel(member.role)));
  }
  if (member.restricted) {
    badges.append(el('span', 'status-badge muted', 'Restricted'));
  }
  if (badges.children.length) copy.append(badges);
  row.append(copy);
  if (conversation && canManageGroupMember(conversation, member)) {
    const action = iconButton('more', 'Manage member', 'icon-btn member-action-btn');
    action.addEventListener('click', () => openMemberActions(conversation, member));
    row.append(action);
  }
  return row;
}

function buildBannedRow(banned, conversation) {
  const row = el('div', 'member-row banned-row');
  row.append(
    makeAvatar({
      name: banned.displayName,
      color: banned.avatarColor,
      avatarUrl: banned.avatarUrl
    })
  );
  const copy = el('div', 'member-copy');
  copy.append(el('strong', '', banned.displayName || banned.username));
  copy.append(el('small', '', `@${banned.username} · Banned`));
  row.append(copy);
  const unban = el('button', 'btn btn-ghost btn-xs', 'Unban');
  unban.type = 'button';
  unban.addEventListener('click', async () => {
    unban.disabled = true;
    try {
      const data = await api.del(
        `/api/conversations/${conversation.id}/members/${banned.id}/block`
      );
      if (data?.conversation) state.activeConversation = data.conversation;
      await refreshGroupManagement(conversation.id);
      toast('Member unbanned.', 'success');
    } catch (error) {
      toast(error.message || 'Could not unban the member.', 'error');
      unban.disabled = false;
    }
  });
  row.append(unban);
  return row;
}

function closeChatInfoModals() {
  for (const modal of [...state.modals]) {
    if (modal.card.querySelector('.modal-header h2')?.textContent === 'Conversation info') {
      modal.close();
    }
  }
}

async function openChatInfo() {
  const conversationId = state.activeId;
  if (!conversationId) return;

  let data;
  try {
    data = await api.get(`/api/conversations/${conversationId}`);
  } catch (error) {
    toast(error.message || 'Could not load conversation info.', 'error');
    return;
  }
  if (state.activeId !== conversationId) return;
  const conversation = data.conversation;
  state.activeConversation = conversation;
  renderChatHeader();
  closeChatInfoModals();

  const body = el('div', 'info-content');
  const hero = el('div', 'info-card');
  if (conversation.isGroup && isGroupManager(conversation)) {
    hero.append(buildGroupAvatarEditor(conversation));
  } else {
    hero.append(
      makeAvatar({
        name: conversation.title,
        color: conversation.avatarColor,
        avatarUrl: conversation.avatarUrl,
        group: conversation.isGroup,
        online: !conversation.isGroup && conversation.online,
        size: 'avatar-xl'
      })
    );
  }
  hero.append(el('h3', '', conversation.title));
  if (conversation.isGroup) {
    const count = conversation.members?.length || 0;
    hero.append(el('p', '', `${count} ${count === 1 ? 'member' : 'members'} · ${roleLabel(conversation.myRole)}`));
  } else {
    hero.append(el('p', '', conversation.online ? 'Online now' : formatLastSeen(conversation.lastSeen)));
  }
  body.append(hero);

  if (!conversation.isGroup) {
    const other = conversation.members?.find((member) => member.id !== state.user?.id);
    if (other) {
      const about = el('div', 'info-block');
      about.append(el('span', 'info-label', 'About'));
      about.append(el('p', '', other.about || 'Available'));
      body.append(about);
      const username = el('div', 'info-block');
      username.append(el('span', 'info-label', 'Username'));
      username.append(el('p', 'ltr', `@${other.username}`));
      body.append(username);
    }
  } else {
    const toolbar = el('div', 'info-toolbar');
    if (isGroupManager(conversation)) {
      const addButton = el('button', 'btn btn-soft', 'Add member');
      addButton.type = 'button';
      addButton.append(svgIcon('plus'));
      addButton.addEventListener('click', () => openAddMember(conversation));
      const editButton = el('button', 'btn btn-ghost', 'Edit name');
      editButton.type = 'button';
      editButton.append(svgIcon('info'));
      editButton.addEventListener('click', () => openEditGroup(conversation));
      toolbar.append(addButton, editButton);
      if (conversation.avatarUrl) {
        const removePhoto = el('button', 'btn btn-ghost', 'Remove group photo');
        removePhoto.type = 'button';
        removePhoto.append(svgIcon('trash'));
        removePhoto.addEventListener('click', async () => {
          const confirmed = await confirmAction({
            title: 'Remove group photo',
            message: 'Do you want to remove this group photo?',
            confirmText: 'Remove',
            danger: true
          });
          if (!confirmed) return;
          removePhoto.disabled = true;
          try {
            const result = await api.del(`/api/conversations/${conversation.id}/avatar`);
            if (result?.conversation) state.activeConversation = result.conversation;
            await loadConversations({ quiet: true });
            renderChatHeader();
            closeChatInfoModals();
            toast('Group photo removed.', 'success');
            await openChatInfo();
          } catch (error) {
            toast(error.message || 'Could not remove the group photo.', 'error');
            removePhoto.disabled = false;
          }
        });
        toolbar.append(removePhoto);
      }
    }
    if (toolbar.children.length) body.append(toolbar);

    const sectionTitle = el('div', 'section-title');
    sectionTitle.append(el('h4', '', 'Members'));
    sectionTitle.append(el('span', '', String(conversation.members?.length || 0)));
    body.append(sectionTitle);

    const memberList = el('div', 'member-list');
    for (const member of conversation.members || []) {
      memberList.append(buildMemberRow(member, conversation));
    }
    body.append(memberList);

    if (isGroupManager(conversation) && conversation.bans?.length) {
      const bannedTitle = el('div', 'section-title');
      bannedTitle.append(el('h4', '', 'Banned'));
      bannedTitle.append(el('span', '', String(conversation.bans.length)));
      body.append(bannedTitle);
      const bannedList = el('div', 'member-list banned-list');
      for (const banned of conversation.bans) {
        bannedList.append(buildBannedRow(banned, conversation));
      }
      body.append(bannedList);
    }
  }

  const close = el('button', 'btn btn-ghost', 'Close');
  close.type = 'button';
  const footer = [close];
  if (conversation.isGroup) {
    const leave = el('button', 'btn btn-danger', 'Leave group');
    leave.type = 'button';
    footer.push(leave);
    leave.addEventListener('click', async () => {
      const confirmed = await confirmAction({
        title: 'Leave group',
        message: 'Do you want to leave this group? You will no longer receive its messages.',
        confirmText: 'Leave',
        danger: true
      });
      if (!confirmed) return;
      try {
        await api.del(`/api/conversations/${conversationId}/leave`);
        closeAllModals();
        closeChat();
        await loadConversations({ quiet: true });
        toast('You left the group.', 'success');
      } catch (error) {
        toast(error.message || 'Could not leave the group.', 'error');
      }
    });
  }
  const modal = openModal({ title: 'Conversation info', body, footer });
  close.addEventListener('click', modal.close);
}

async function openAddMember(conversation) {
  if (!conversation?.isGroup) return;
  const existing = new Set((conversation.members || []).map((member) => member.id));
  const banned = new Set((conversation.bans || []).map((member) => member.id));
  let users = [];
  let query = '';
  const search = el('div', 'modal-search');
  search.append(svgIcon('search'));
  const searchInput = el('input');
  searchInput.type = 'search';
  searchInput.placeholder = 'Search for a person';
  search.append(searchInput);
  const list = el('div', 'user-list');
  const body = el('div', 'add-member-content');
  body.append(search, list);
  const cancel = el('button', 'btn btn-ghost', 'Cancel');
  cancel.type = 'button';
  const modal = openModal({ title: 'Add member', body, footer: [cancel] });
  cancel.addEventListener('click', modal.close);

  const render = () => {
    list.replaceChildren();
    const term = query.trim().toLowerCase();
    const available = users.filter((user) => {
      if (existing.has(user.id) || banned.has(user.id)) return false;
      if (!term) return true;
      return `${user.displayName || ''} ${user.username || ''}`.toLowerCase().includes(term);
    });
    if (!available.length) {
      list.append(el('div', 'empty-list', term ? 'No matching users.' : 'All users are already members.'));
      return;
    }
    for (const user of available) {
      list.append(buildUserRow(user, async () => {
        try {
          const data = await api.post(`/api/conversations/${conversation.id}/members`, {
            userId: user.id
          });
          modal.close();
          state.activeConversation = data.conversation;
          await loadConversations({ quiet: true });
          renderChatHeader();
          toast('Member added to the group.', 'success');
          await openChatInfo();
        } catch (error) {
          toast(error.message || 'Could not add the member.', 'error');
        }
      }, svgIcon('plus', 'row-icon')));
    }
  };

  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    render();
  });
  list.append(el('div', 'empty-list', 'Loading users...'));

  try {
    const data = await api.get('/api/users');
    users = Array.isArray(data?.users) ? data.users : [];
    render();
  } catch (error) {
    list.replaceChildren();
    list.append(el('div', 'empty-list', 'Could not load users.'));
    toast(error.message || 'Could not load users.', 'error');
  }
}

function openEditGroup(conversation) {
  if (!isGroupManager(conversation)) return;
  const field = el('label', 'field');
  field.append(el('span', '', 'Group name'));
  const input = el('input');
  input.type = 'text';
  input.maxLength = 80;
  input.value = conversation.title || '';
  field.append(input);
  const body = el('div', 'edit-group-content');
  body.append(field);
  const cancel = el('button', 'btn btn-ghost', 'Cancel');
  cancel.type = 'button';
  const save = el('button', 'btn btn-primary', 'Save');
  save.type = 'button';
  const modal = openModal({ title: 'Edit group', body, footer: [cancel, save] });
  cancel.addEventListener('click', modal.close);
  save.addEventListener('click', async () => {
    const name = input.value.trim();
    if (name.length < 2) {
      toast('Group name is too short.', 'error');
      input.focus();
      return;
    }
    save.disabled = true;
    save.textContent = 'Saving...';
    try {
      const data = await api.patch(`/api/conversations/${conversation.id}`, { name });
      modal.close();
      state.activeConversation = data.conversation;
      await loadConversations({ quiet: true });
      renderChatHeader();
      toast('Group name updated.', 'success');
      await openChatInfo();
    } catch (error) {
      toast(error.message || 'Could not update the group.', 'error');
      save.disabled = false;
      save.textContent = 'Save';
    }
  });
}

/* ==========================================================================
   Global events and bootstrap
   ========================================================================== */

function onDocumentClick(event) {
  if (
    !dom.emojiPicker.hidden &&
    !dom.emojiPicker.contains(event.target) &&
    !dom.emojiBtn.contains(event.target)
  ) {
    dom.emojiPicker.hidden = true;
  }
}

function onGlobalKeydown(event) {
  if (event.key === 'Escape') {
    if (!dom.lightbox.hidden) {
      closeLightbox();
      return;
    }
    if (!dom.contextMenu.hidden) {
      closeContextMenu();
      return;
    }
    if (!dom.emojiPicker.hidden) {
      dom.emojiPicker.hidden = true;
      return;
    }
    if (state.modals.length) {
      closeTopModal();
      return;
    }
    if (state.activeId && window.innerWidth <= 860) {
      closeChat();
    }
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && state.user) {
    event.preventDefault();
    dom.conversationSearch.focus();
  }
}

function bindEvents() {
  dom.authTabs.forEach((tab) => {
    tab.addEventListener('click', () => setAuthMode(tab.dataset.authTab));
  });
  dom.authForm.addEventListener('submit', onAuthSubmit);
  for (const input of [dom.authUsername, dom.authDisplayName, dom.authPassword]) {
    input.addEventListener('input', () => showAuthError(''));
  }
  dom.demoChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      setAuthMode('login');
      dom.authUsername.value = chip.dataset.demo || '';
      dom.authPassword.value = '12345678';
      dom.authUsername.focus();
      toast(`Filled in the credentials for ${chip.textContent.trim()}.`, 'info');
    });
  });

  dom.meButton.addEventListener('click', openProfile);
  dom.notificationsBtn.addEventListener('click', requestNotifications);
  dom.newChatBtn.addEventListener('click', openNewChat);
  dom.emptyNewChat.addEventListener('click', openNewChat);
  dom.themeBtn.addEventListener('click', toggleTheme);
  dom.logoutBtn.addEventListener('click', logout);
  dom.conversationSearch.addEventListener('input', () => {
    state.search = dom.conversationSearch.value;
    renderConversations();
  });

  dom.backBtn.addEventListener('click', closeChat);
  dom.chatContact.addEventListener('click', openChatInfo);
  dom.chatInfoBtn.addEventListener('click', openChatInfo);
  dom.chatNotificationsBtn.addEventListener('click', toggleMute);
  dom.loadOlder.addEventListener('click', loadOlder);
  dom.messagesScroll.addEventListener('scroll', onMessagesScroll, { passive: true });

  dom.composer.addEventListener('submit', onSendSubmit);
  dom.messageInput.addEventListener('input', onComposerInput);
  dom.messageInput.addEventListener('keydown', onComposerKeydown);
  dom.messageInput.addEventListener('blur', () => setTimeout(stopTyping, 120));
  dom.emojiBtn.addEventListener('click', toggleEmojiPicker);
  dom.attachBtn.addEventListener('click', () => {
    dom.fileInput.accept = '';
    dom.fileInput.click();
  });
  dom.voiceBtn.addEventListener('click', onVoiceButton);
  dom.recordCancel.addEventListener('click', () => stopVoiceRecording({ cancel: true }));
  dom.recordStop.addEventListener('click', () => stopVoiceRecording());
  dom.fileInput.addEventListener('change', onFilePicked);

  dom.lightboxClose.addEventListener('click', closeLightbox);
  dom.lightbox.addEventListener('click', (event) => {
    if (event.target === dom.lightbox) closeLightbox();
  });
  dom.contextMenu.addEventListener('contextmenu', (event) => event.preventDefault());

  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onGlobalKeydown);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) markActiveRead();
  });
  window.addEventListener('n2n:unauthorized', onUnauthorized);
  window.addEventListener('online', () => setConnection('connecting'));
  window.addEventListener('offline', () => setConnection('offline'));
  window.addEventListener('focus', markActiveRead);
  window.addEventListener('beforeunload', () => {
    cancelVoiceRecording();
    state.socket?.disconnect();
  });
}

function init() {
  state.muted = loadMuted();
  applyTheme(getInitialTheme());
  bindEvents();
  buildEmojiPicker();
  updateNotificationState();
  autoResizeComposer();
  updateComposerState();
  bootstrap();
}

init();
