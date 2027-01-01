import { fail, requireToken } from './http.js';

const SESSION_COOKIE = 'jules_web_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const OAUTH_STATE_TTL_SECONDS = 10 * 60;
const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_USER_URL = 'https://api.github.com/user';
const GITHUB_ACCEPT = 'application/vnd.github+json';
const GITHUB_API_VERSION = '2022-11-28';
const GITHUB_SCOPES = 'repo workflow';

const SQL = {
  findUserByGithubId:
    'SELECT id, github_id, login, email, avatar_url FROM users WHERE github_id = ?',
  insertUser:
    'INSERT INTO users (id, github_id, login, email, avatar_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  updateUser:
    'UPDATE users SET login = ?, email = ?, avatar_url = ?, updated_at = ? WHERE id = ?',
  upsertConnection:
    'INSERT INTO connections (user_id, encrypted_access_token, encrypted_refresh_token, access_expires_at, refresh_expires_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET encrypted_access_token = excluded.encrypted_access_token, encrypted_refresh_token = excluded.encrypted_refresh_token, access_expires_at = excluded.access_expires_at, refresh_expires_at = excluded.refresh_expires_at, updated_at = excluded.updated_at',
  findConnection:
    'SELECT encrypted_access_token, encrypted_refresh_token, access_expires_at FROM connections WHERE user_id = ?',
  insertSession:
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  findSession:
    'SELECT s.token_hash, s.user_id, s.expires_at, u.id AS user_key, u.github_id, u.login, u.email, u.avatar_url FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?',
  deleteSession: 'DELETE FROM sessions WHERE token_hash = ?',
  findOauthState:
    'SELECT state, code_verifier, return_to, expires_at FROM oauth_states WHERE state = ?',
  deleteOauthState: 'DELETE FROM oauth_states WHERE state = ?',
};

function toBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function fromBytes(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64UrlEncode(bytes) {
  return fromBytes(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(
    Math.ceil(value.length / 4) * 4,
    '=',
  );
  return toBytes(padded);
}

export function randomToken(bytes = 32) {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256Base64Url(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return base64UrlEncode(new Uint8Array(digest));
}

export function isSecureRequest(context) {
  return String(context?.request?.url || '').startsWith('https://');
}

export function sessionCookie(token, maxAgeSeconds = SESSION_TTL_SECONDS, secure = true) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function requestHeader(request, name) {
  return request?.headers?.get(name) || '';
}

export function getCookie(request, name) {
  const header = requestHeader(request, 'cookie');
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return part.slice(index + 1).trim();
      }
    }
  }
  return null;
}

async function getEncryptionKey(env) {
  const raw = env.TOKEN_ENCRYPTION_KEY;
  if (!raw) return null;
  try {
    const bytes = toBytes(raw);
    if (bytes.length !== 32) return null;
    return await crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, [
      'encrypt',
      'decrypt',
    ]);
  } catch {
    try {
      const bytes = toBytes(raw.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(raw.length / 4) * 4, '='));
      if (bytes.length !== 32) return null;
      return await crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, [
        'encrypt',
        'decrypt',
      ]);
    } catch {
      return null;
    }
  }
}

async function asCryptoKey(key) {
  if (key && key.type === 'secret') return key;
  return crypto.subtle.importKey('raw', key, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptToken(plainText, key) {
  const cryptoKey = await asCryptoKey(key);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, new TextEncoder().encode(plainText)),
  );
  return `v1.${base64UrlEncode(iv)}.${base64UrlEncode(ciphertext)}`;
}

export async function decryptToken(payload, key) {
  if (typeof payload !== 'string') return null;
  const match = /^v1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(payload);
  if (!match) return null;
  try {
    const cryptoKey = await asCryptoKey(key);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64UrlDecode(match[1]) },
      cryptoKey,
      base64UrlDecode(match[2]),
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    return null;
  }
}

async function getSessionRecord(context, tokenHash) {
  return context.env.jules_web
    .prepare(SQL.findSession)
    .bind(tokenHash)
    .first();
}

/**
 * Resolves the signed-in user and their GitHub token from the session cookie.
 * Returns { ok: false, reason } when the cookie is present but unusable, so a
 * route can say "sign in again" instead of silently using a fallback token.
 */
export async function getSessionUser(context) {
  const token = getCookie(context.request, SESSION_COOKIE);
  if (!token) return { ok: false, reason: 'anonymous' };

  const key = await getEncryptionKey(context.env);
  if (!key) return { ok: false, reason: 'missing-key' };

  const tokenHash = await sha256Base64Url(token);
  const row = await getSessionRecord(context, tokenHash);
  if (!row) return { ok: false, reason: 'invalid' };

  if (Date.parse(row.expires_at) <= Date.now()) {
    await context.env.jules_web.prepare(SQL.deleteSession).bind(tokenHash).run();
    return { ok: false, reason: 'expired' };
  }

  const connection = await context.env.jules_web
    .prepare(SQL.findConnection)
    .bind(row.user_id)
    .first();
  if (!connection) return { ok: false, reason: 'no-connection' };

  const tokenValue = await decryptToken(connection.encrypted_access_token, key);
  if (!tokenValue) return { ok: false, reason: 'decrypt' };

  return {
    ok: true,
    token: tokenValue,
    user: {
      id: row.user_key,
      githubId: row.github_id,
      login: row.login,
      email: row.email,
      avatarUrl: row.avatar_url,
    },
  };
}

export async function createSession(context, userId) {
  const token = randomToken(32);
  const tokenHash = await sha256Base64Url(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();

  await context.env.jules_web
    .prepare(SQL.insertSession)
    .bind(tokenHash, userId, expiresAt, now.toISOString())
    .run();

  return {
    token,
    expiresAt,
    cookie: sessionCookie(token, SESSION_TTL_SECONDS, isSecureRequest(context)),
  };
}

export async function destroySession(context) {
  const token = getCookie(context.request, SESSION_COOKIE);
  if (!token) return;
  const tokenHash = await sha256Base64Url(token);
  await context.env.jules_web.prepare(SQL.deleteSession).bind(tokenHash).run();
}

function redirectUri(context) {
  const site = context.env.PUBLIC_SITE_URL;
  const base = site ? new URL(site).toString() : new URL(context.request.url).origin;
  return new URL('/api/auth/callback', base).toString();
}

function safeReturnTo(value) {
  if (typeof value !== 'string') return '/';
  const candidate = value.trim();
  if (!candidate.startsWith('/') || candidate.startsWith('//')) return '/';
  if (candidate.includes('\\') || /[\u0000-\u001f]/.test(candidate)) return '/';
  return candidate;
}

export async function startOAuth(context, returnTo) {
  const clientId = context.env?.GITHUB_APP_CLIENT_ID;
  const clientSecret = context.env?.GITHUB_APP_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return fail('GitHub App sign-in is not configured on the server.', 500);
  }

  const state = randomToken(32);
  const codeVerifier = randomToken(32);
  const challengeDigest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(codeVerifier),
  );
  const codeChallenge = base64UrlEncode(new Uint8Array(challengeDigest));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + OAUTH_STATE_TTL_SECONDS * 1000).toISOString();

  await context.env.jules_web
    .prepare(
      'INSERT INTO oauth_states (state, code_verifier, return_to, expires_at) VALUES (?, ?, ?, ?)',
    )
    .bind(state, codeVerifier, safeReturnTo(returnTo), expiresAt)
    .run();

  const url = new URL(GITHUB_AUTHORIZE_URL);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri(context));
  url.searchParams.set('scope', GITHUB_SCOPES);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');

  return url.toString();
}

async function exchangeCode(context, code, codeVerifier) {
  const response = await fetch(GITHUB_TOKEN_URL, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'user-agent': 'jules-web',
    },
    body: JSON.stringify({
      client_id: context.env.GITHUB_APP_CLIENT_ID,
      client_secret: context.env.GITHUB_APP_CLIENT_SECRET,
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri(context),
    }),
    signal: AbortSignal.timeout(20_000),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || typeof payload.access_token !== 'string') {
    const description = payload?.error_description || payload?.error || 'GitHub rejected the authorization code.';
    return fail(`GitHub sign-in failed: ${description}`, 400);
  }

  return payload;
}

async function fetchGitHubUser(token) {
  const response = await fetch(GITHUB_USER_URL, {
    headers: {
      accept: GITHUB_ACCEPT,
      authorization: `Bearer ${token}`,
      'user-agent': 'jules-web',
      'x-github-api-version': GITHUB_API_VERSION,
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) return null;
  return response.json();
}

const sessionMessages = {
  expired: 'Your sign-in session expired. Sign in again.',
  invalid: 'Your sign-in session is no longer valid. Sign in again.',
  'missing-key': 'Server token encryption is not configured. Contact the site administrator.',
  decrypt: 'Your saved GitHub token could not be decrypted. Sign in again.',
  'no-connection': 'No GitHub connection is attached to your account. Sign in again.',
};

/**
 * Resolves the GitHub token for a request. A valid session wins; otherwise a
 * manual token (body userToken or x-github-token header) is used. When a cookie
 * is present but unusable, the reason is surfaced so the UI can ask for a new
 * sign-in instead of silently falling back to a different account's token.
 */
export async function resolveGithubToken(context, body = {}) {
  const manual = requireToken(body.userToken) ||
    requireToken(requestHeader(context.request, 'x-github-token'));
  const session = await getSessionUser(context);

  if (session.ok) return { token: session.token, user: session.user, mode: 'session' };
  if (manual) return { token: manual, user: null, mode: 'manual' };
  if (session.reason && session.reason !== 'anonymous') {
    return { token: '', user: null, mode: 'session', reason: session.reason };
  }
  return { token: '', user: null, mode: null };
}

export function authFailure(result) {
  if (result.mode === 'session') {
    return fail(
      sessionMessages[result.reason] || 'Your sign-in session is no longer valid. Sign in again.',
      401,
      { authRequired: true, authError: result.reason },
    );
  }
  return fail('Sign in with GitHub or add a GitHub token in Settings.', 401, {
    authRequired: true,
  });
}
  export async function completeOAuth(context, code, state) {
  if (typeof code !== 'string' || !code) return fail('Missing GitHub authorization code.', 400);
  if (typeof state !== 'string' || !state) return fail('Missing sign-in state.', 400);

  const key = await getEncryptionKey(context.env);
  if (!key) return fail('Token encryption is not configured on the server.', 500);

  const oauthRow = await context.env.jules_web
    .prepare(SQL.findOauthState)
    .bind(state)
    .first();
  if (!oauthRow) return fail('The sign-in session is invalid. Try again.', 400);
  if (Date.parse(oauthRow.expires_at) <= Date.now()) {
    await context.env.jules_web.prepare(SQL.deleteOauthState).bind(state).run();
    return fail('The sign-in session expired. Try again.', 400);
  }

  // Single use: consume the state before doing any network work.
  await context.env.jules_web.prepare(SQL.deleteOauthState).bind(state).run();

  const tokenPayload = await exchangeCode(context, code, oauthRow.code_verifier);
  if (tokenPayload.ok === false) return tokenPayload;

  const githubUser = await fetchGitHubUser(tokenPayload.access_token);
  if (!githubUser || typeof githubUser.id !== 'number' || typeof githubUser.login !== 'string') {
    return fail('GitHub could not confirm the signed-in account.', 502);
  }

  const now = new Date().toISOString();
  const userId = `gh_${githubUser.id}`;
  const existing = await context.env.jules_web
    .prepare(SQL.findUserByGithubId)
    .bind(githubUser.id)
    .first();

  if (existing) {
    await context.env.jules_web
      .prepare(SQL.updateUser)
      .bind(githubUser.login, githubUser.email ?? null, githubUser.avatar_url ?? null, now, existing.id)
      .run();
  } else {
    await context.env.jules_web
      .prepare(SQL.insertUser)
      .bind(
        userId,
        githubUser.id,
        githubUser.login,
        githubUser.email ?? null,
        githubUser.avatar_url ?? null,
        now,
        now,
      )
      .run();
  }

  const encryptedAccessToken = await encryptToken(tokenPayload.access_token, key);
  const accessExpiresAt =
    typeof tokenPayload.expires_in === 'number'
      ? new Date(Date.now() + tokenPayload.expires_in * 1000).toISOString()
      : null;

  await context.env.jules_web
    .prepare(SQL.upsertConnection)
    .bind(
      userId,
      encryptedAccessToken,
      null,
      accessExpiresAt,
      null,
      now,
    )
    .run();

  const session = await createSession(context, userId);
  return {
    ok: true,
    user: {
      id: userId,
      githubId: githubUser.id,
      login: githubUser.login,
      email: githubUser.email ?? null,
      avatarUrl: githubUser.avatar_url ?? null,
    },
    setCookie: session.cookie,
    returnTo: safeReturnTo(oauthRow.return_to),
  };
}