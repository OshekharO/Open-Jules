const STORAGE_KEY = 'jules-web.chats.v2';
const ACTIVE_KEY = 'jules-web.active-chat.v2';
const MAX_CHATS = 100;
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

export function makeId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createChat() {
  const now = new Date().toISOString();
  return {
    id: makeId(),
    title: 'New chat',
    repo: '',
    model: DEFAULT_MODEL,
    branch: '',
    branchTouched: false,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

function isValidMessage(message) {
  return (
    message &&
    typeof message === 'object' &&
    typeof message.id === 'string' &&
    (message.role === 'user' || message.role === 'assistant') &&
    typeof message.content === 'string' &&
    typeof message.createdAt === 'string'
  );
}

function normalizeChat(chat) {
  return {
    id: chat.id,
    title: typeof chat.title === 'string' && chat.title ? chat.title : 'New chat',
    repo: typeof chat.repo === 'string' ? chat.repo : '',
    model: typeof chat.model === 'string' && chat.model ? chat.model : DEFAULT_MODEL,
    branch: typeof chat.branch === 'string' ? chat.branch : '',
    branchTouched: chat.branchTouched === true,
    messages: Array.isArray(chat.messages) ? chat.messages.filter(isValidMessage) : [],
    createdAt: typeof chat.createdAt === 'string' ? chat.createdAt : new Date().toISOString(),
    updatedAt: typeof chat.updatedAt === 'string' ? chat.updatedAt : new Date().toISOString(),
  };
}

/**
 * Reads saved chats.
 *
 * Returns an empty array when nothing is stored, the payload is malformed, or
 * storage is unavailable. Never throws: a blocked storage area must not break
 * the app.
 */
export function loadChats() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((chat) => chat && typeof chat.id === 'string')
      .map(normalizeChat)
      .slice(0, MAX_CHATS)
      .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
  } catch {
    return [];
  }
}

/** Returns false when the browser refuses the write. */
export function saveChats(chats) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
    return true;
  } catch {
    return false;
  }
}

export function loadActiveChatId() {
  try {
    return window.localStorage.getItem(ACTIVE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveActiveChatId(chatId) {
  try {
    if (chatId) window.localStorage.setItem(ACTIVE_KEY, chatId);
    else window.localStorage.removeItem(ACTIVE_KEY);
  } catch {
    // Ignore: the active chat still works for this session.
  }
}

export function titleFromPrompt(prompt) {
  const line = prompt.replace(/\s+/g, ' ').trim();
  if (!line) return 'New chat';
  return line.length > 64 ? `${line.slice(0, 61).trimEnd()}...` : line;
}

export function formatRelativeTime(value, now = new Date()) {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) return '';
  const seconds = Math.max(0, now.getTime() - timestamp) / 1000;
  if (seconds < 45) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}