import assert from 'node:assert/strict';

import { onRequestGet as login } from '../functions/api/auth/login.js';
import { onRequestGet as callback } from '../functions/api/auth/callback.js';
import { onRequestPost as logout } from '../functions/api/auth/logout.js';
import { onRequestGet as me } from '../functions/api/auth/me.js';
import { onRequestPost as listRepos } from '../functions/api/repos.js';
import { onRequestPost as run } from '../functions/api/run.js';
import { decryptToken, sha256Base64Url } from '../functions/api/_lib/auth.js';

const ORIGIN = 'https://jules-web.cv';
const CLIENT_ID = 'test-client-id';
const CLIENT_SECRET = 'test-client-secret';
const SESSION_TOKEN = 'ghu_session_token';
const MANUAL_TOKEN = 'ghu_manual_token';
const KEY_BYTES = new Uint8Array(32).fill(7);
const TOKEN_ENCRYPTION_KEY = Buffer.from(KEY_BYTES).toString('base64');

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function createMockD1() {
  const users = new Map();
  const usersByGithubId = new Map();
  const connections = new Map();
  const sessions = new Map();
  const oauthStates = new Map();

  function first(sql, params) {
    if (sql.includes('FROM oauth_states WHERE state = ?')) {
      return oauthStates.get(params[0]) || null;
    }
    if (sql.includes('FROM users WHERE github_id = ?')) {
      return usersByGithubId.get(params[0]) || null;
    }
    if (sql.includes('FROM connections WHERE user_id = ?')) {
      return connections.get(params[0]) || null;
    }
    if (sql.includes('FROM sessions s JOIN users u')) {
      const session = sessions.get(params[0]);
      if (!session) return null;
      const user = users.get(session.user_id);
      if (!user) return null;
      return {
        ...session,
        user_key: user.id,
        github_id: user.github_id,
        login: user.login,
        email: user.email,
        avatar_url: user.avatar_url,
      };
    }
    throw new Error(`Unsupported SELECT: ${sql}`);
  }

  function run(sql, params) {
    if (sql.includes('INSERT INTO oauth_states')) {
      oauthStates.set(params[0], {
        state: params[0],
        code_verifier: params[1],
        return_to: params[2],
        expires_at: params[3],
      });
      return { meta: { changes: 1 } };
    }
    if (sql.includes('INSERT INTO users')) {
      const [id, githubId, login, email, avatarUrl, createdAt, updatedAt] = params;
      const row = { id, github_id: githubId, login, email, avatar_url: avatarUrl, created_at: createdAt, updated_at: updatedAt };
      users.set(id, row);
      usersByGithubId.set(githubId, row);
      return { meta: { changes: 1 } };
    }
    if (sql.includes('UPDATE users')) {
      const [login, email, avatarUrl, updatedAt, id] = params;
      const row = users.get(id);
      if (!row) throw new Error('Unknown user in UPDATE');
      Object.assign(row, { login, email, avatar_url: avatarUrl, updated_at: updatedAt });
      return { meta: { changes: 1 } };
    }
    if (sql.includes('INSERT INTO connections')) {
      const [userId, encryptedAccessToken, encryptedRefreshToken, accessExpiresAt, refreshExpiresAt, updatedAt] = params;
      connections.set(userId, {
        user_id: userId,
        encrypted_access_token: encryptedAccessToken,
        encrypted_refresh_token: encryptedRefreshToken,
        access_expires_at: accessExpiresAt,
        refresh_expires_at: refreshExpiresAt,
        updated_at: updatedAt,
      });
      return { meta: { changes: 1 } };
    }
    if (sql.includes('INSERT INTO sessions')) {
      const [tokenHash, userId, expiresAt, createdAt] = params;
      sessions.set(tokenHash, { token_hash: tokenHash, user_id: userId, expires_at: expiresAt, created_at: createdAt });
      return { meta: { changes: 1 } };
    }
    if (sql.includes('DELETE FROM oauth_states')) {
      oauthStates.delete(params[0]);
      return { meta: { changes: 1 } };
    }
    if (sql.includes('DELETE FROM sessions')) {
      sessions.delete(params[0]);
      return { meta: { changes: 1 } };
    }
    throw new Error(`Unsupported statement: ${sql}`);
  }

  return {
    tables: { users, connections, sessions, oauthStates },
    prepare(sql) {
      const bound = (params) => ({
        first: () => Promise.resolve(first(sql, params)),
        all: () => Promise.resolve(first(sql, params) ? [first(sql, params)] : []),
        run: () => Promise.resolve(run(sql, params)),
      });
      return {
        bind: (...params) => bound(params),
        first: () => Promise.resolve(first(sql, [])),
        all: () => Promise.resolve([]),
        run: () => Promise.resolve(run(sql, [])),
      };
    },
  };
}

function installGitHubMock({ exchangeFails = false } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const method = init.method ?? 'GET';
    calls.push({ href, method, body: init.body, headers: init.headers });

    if (href === 'https://github.com/login/oauth/access_token') {
      if (exchangeFails) {
        return jsonResponse({ error: 'invalid_grant', error_description: 'Code rejected' }, 400);
      }
      return jsonResponse({
        access_token: SESSION_TOKEN,
        token_type: 'bearer',
        scope: 'repo workflow',
      });
    }
    if (href === 'https://api.github.com/user') {
      return jsonResponse({
        id: 42,
        login: 'octocat',
        email: 'octocat@example.com',
        avatar_url: 'https://avatars.example/octocat.png',
      });
    }
    if (href.includes('/user/repos')) {
      return jsonResponse([
        {
          id: 7,
          name: 'widgets',
          full_name: 'acme/widgets',
          owner: { login: 'acme' },
          private: false,
          default_branch: 'main',
          html_url: 'https://github.com/acme/widgets',
          archived: false,
        },
      ]);
    }
    if (href.endsWith('/repos/acme/widgets')) {
      return jsonResponse({ default_branch: 'main' });
    }
    if (href.endsWith('/actions/workflows/jules-web-agent.yml/dispatches')) {
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected GitHub call: ${method} ${href}`);
  };
  return calls;
}

function testEnv() {
  const jules_web = createMockD1();
  return {
    jules_web,
    tables: jules_web.tables,
    GITHUB_APP_CLIENT_ID: CLIENT_ID,
    GITHUB_APP_CLIENT_SECRET: CLIENT_SECRET,
    TOKEN_ENCRYPTION_KEY,
    PUBLIC_SITE_URL: ORIGIN,
  };
}

function makeRequest(path, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function post(handler, payload, options = {}) {
  const context = { request: makeRequest('/api/x', { method: 'POST', body: payload, ...options }) };
  if (options.env) context.env = options.env;
  const response = await handler(context);
  return { status: response.status, data: await response.json().catch(() => null), headers: response.headers };
}

async function get(handler, path, options = {}) {
  const context = { request: makeRequest(path, options) };
  if (options.env) context.env = options.env;
  const response = await handler(context);
  return { status: response.status, data: await response.json().catch(() => null), headers: response.headers, location: response.headers.get('location') };
}

function sessionCookieFrom(response) {
  const cookie = response.headers.get('set-cookie') || '';
  const match = /(?:^|;\s*)jules_web_session=([^;]+)/.exec(cookie);
  assert.ok(match, `expected a session cookie, got: ${cookie}`);
  return match[1];
}

function parseSetCookie(response) {
  return response.headers.get('set-cookie') || '';
}

async function loginAndCallback(env) {
  const loginResponse = await login({
    request: new Request(`${ORIGIN}/api/auth/login?return_to=/settings`),
    env,
  });
  assert.equal(loginResponse.status, 302);
  const authorize = new URL(loginResponse.headers.get('location'));
  assert.equal(authorize.origin, 'https://github.com');
  assert.equal(authorize.searchParams.get('client_id'), CLIENT_ID);
  assert.equal(authorize.searchParams.get('scope'), 'repo workflow');
  assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(authorize.searchParams.get('state'));
  assert.equal(authorize.searchParams.get('redirect_uri'), `${ORIGIN}/api/auth/callback`);

  const state = authorize.searchParams.get('state');
  const verifier = env.tables.oauthStates.get(state).code_verifier;
  const challengeDigest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
  );
  const expectedChallenge = Buffer.from(challengeDigest).toString('base64url');
  assert.equal(authorize.searchParams.get('code_challenge'), expectedChallenge);
  assert.notEqual(verifier, expectedChallenge);

  const callbackResponse = await callback({
    request: new Request(`${ORIGIN}/api/auth/callback?code=good-code&state=${state}`),
    env,
  });
  assert.equal(callbackResponse.status, 302);
  assert.equal(callbackResponse.headers.get('location'), `${ORIGIN}/settings`);
  assert.match(parseSetCookie(callbackResponse), /HttpOnly/);
  assert.match(parseSetCookie(callbackResponse), /SameSite=Lax/);
  assert.match(parseSetCookie(callbackResponse), /Secure/);
  return { state, verifier, cookie: sessionCookieFrom(callbackResponse), authorize, callbackResponse };
}

// Login requires OAuth app credentials.
{
  const result = await login({ request: new Request(`${ORIGIN}/api/auth/login`) });
  assert.equal(result.status, 500);
  assert.match((await result.json()).error, /not configured/);
  console.log('login requires OAuth app credentials OK');
}

// Full sign-in: PKCE, encrypted token vault, session cookie, user row.
{
  const env = testEnv();
  const githubCalls = installGitHubMock();
  const { state, verifier, cookie, authorize } = await loginAndCallback(env);

  // The exchange uses the stored verifier and never sends the challenge.
  const exchange = githubCalls.find((call) => call.href === 'https://github.com/login/oauth/access_token');
  assert.ok(exchange, 'token exchange must be called');
  const exchanged = JSON.parse(exchange.body);
  assert.equal(exchanged.code_verifier, verifier);
  assert.equal(exchanged.client_id, CLIENT_ID);
  assert.equal(exchanged.client_secret, CLIENT_SECRET);
  assert.equal(exchanged.code, 'good-code');
  assert.equal(exchanged.code_challenge, undefined);

  const user = env.tables.users.get('gh_42');
  assert.ok(user, 'user row must be created');
  assert.equal(user.login, 'octocat');
  assert.equal(user.github_id, 42);

  const connection = env.tables.connections.get('gh_42');
  assert.ok(connection, 'connection row must be created');
  assert.ok(
    !connection.encrypted_access_token.includes(SESSION_TOKEN),
    'access token must be encrypted at rest',
  );
  assert.equal(
    await decryptToken(connection.encrypted_access_token, KEY_BYTES),
    SESSION_TOKEN,
  );

  const sessionHash = await sha256Base64Url(cookie);
  assert.ok(env.tables.sessions.has(sessionHash), 'session must be stored hashed');
  assert.ok(![...env.tables.sessions.keys()].includes(cookie), 'raw session token must not be stored');
  assert.ok(env.tables.sessions.get(sessionHash).expires_at > new Date().toISOString());

  assert.equal(authorize.searchParams.get('state'), state);
  console.log('GitHub App sign-in PKCE and encrypted session OK');
}

// Callback rejects a reused or unknown state and redirects with an error flag.
{
  const env = testEnv();
  installGitHubMock();
  const { state } = await loginAndCallback(env);

  const reused = await callback({
    request: new Request(`${ORIGIN}/api/auth/callback?code=good-code&state=${state}`),
    env,
  });
  assert.equal(reused.status, 302);
  assert.match(reused.headers.get('location'), /auth_error=signin_failed/);
  console.log('OAuth state is single-use OK');
}

// /api/auth/me returns the account from the session cookie.
{
  const env = testEnv();
  installGitHubMock();
  const { cookie } = await loginAndCallback(env);

  const anonymous = await get(me, '/api/auth/me', { env });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.data.authRequired, true);

  const signedIn = await get(me, '/api/auth/me', { cookie: `jules_web_session=${cookie}`, env });
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.data.ok, true);
  assert.equal(signedIn.data.auth, 'session');
  assert.equal(signedIn.data.user.login, 'octocat');
  assert.equal(signedIn.data.user.githubId, 42);
  console.log('session /api/auth/me OK');
}

// Session auth is used by repo listing and run dispatch, with no manual token.
{
  const env = testEnv();
  const githubCalls = installGitHubMock();
  const { cookie } = await loginAndCallback(env);
  const sessionHeader = `jules_web_session=${cookie}`;

  const check = await get(me, '/api/auth/me', { cookie: sessionHeader, env });
  assert.equal(check.status, 200);

  const repos = await post(listRepos, { repo: 'acme/widgets' }, { cookie: sessionHeader, env });
  assert.equal(repos.status, 200, JSON.stringify(repos.data));
  assert.equal(repos.data.repos.length, 1);
  const repoCall = githubCalls.find((call) => call.href.includes('/user/repos'));
  assert.equal(repoCall.headers.authorization, `Bearer ${SESSION_TOKEN}`);

  const dispatched = await post(
    run,
    { repo: 'acme/widgets', prompt: 'Add a test' },
    { cookie: sessionHeader, env },
  );
  assert.equal(dispatched.status, 200);
  assert.equal(dispatched.data.ok, true);
  const dispatchCall = githubCalls.find((call) => call.href.endsWith('/dispatches'));
  assert.equal(dispatchCall.headers.authorization, `Bearer ${SESSION_TOKEN}`);
  assert.equal(
    dispatchCall.body,
    JSON.stringify({
      ref: 'main',
      inputs: { user_prompt: 'Add a test', language: 'en' },
    }),
  );
  console.log('session auth for /api/repos and /api/run OK');
}

// Manual tokens still work when no session exists.
{
  const env = testEnv();
  const githubCalls = installGitHubMock();

  const repos = await post(listRepos, { userToken: MANUAL_TOKEN });
  assert.equal(repos.status, 200);
  assert.equal(githubCalls.find((call) => call.href.includes('/user/repos')).headers.authorization, `Bearer ${MANUAL_TOKEN}`);
  console.log('manual token fallback OK');
}

// Logout deletes the session and clears the cookie.
{
  const env = testEnv();
  installGitHubMock();
  const { cookie } = await loginAndCallback(env);
  const sessionHeader = `jules_web_session=${cookie}`;

  const signedOut = await post(logout, {}, { cookie: sessionHeader, env });
  assert.equal(signedOut.status, 200);
  assert.match(parseSetCookie(signedOut), /jules_web_session=;/);
  assert.match(parseSetCookie(signedOut), /Max-Age=0/);
  assert.equal([...env.tables.sessions.keys()].length, 0, 'logout must delete the session row');

  const after = await get(me, '/api/auth/me', { cookie: sessionHeader, env });
  assert.equal(after.status, 401);
  console.log('logout revokes the session OK');
}

// Invalid session cookies are rejected without calling GitHub.
{
  const env = testEnv();
  installGitHubMock();
  const repos = await post(listRepos, { repo: 'acme/widgets' }, { cookie: 'jules_web_session=not-a-real-session', env });
  assert.equal(repos.status, 401);
  assert.equal(repos.data.authRequired, true);
  assert.equal(repos.data.authError, 'invalid');
  console.log('invalid session rejected OK');
}

// A failed token exchange redirects to the app with an error flag.
{
  const env = testEnv();
  installGitHubMock({ exchangeFails: true });
  const loginResponse = await login({
    request: new Request(`${ORIGIN}/api/auth/login?return_to=/`),
    env,
  });
  const state = new URL(loginResponse.headers.get('location')).searchParams.get('state');
  const failed = await callback({
    request: new Request(`${ORIGIN}/api/auth/callback?code=bad&state=${state}`),
    env,
  });
  assert.equal(failed.status, 302);
  assert.match(failed.headers.get('location'), /auth_error=signin_failed/);
  assert.equal(env.tables.sessions.size, 0, 'failed sign-in must not create a session');
  console.log('failed GitHub exchange handled OK');
}

console.log('auth verification complete');