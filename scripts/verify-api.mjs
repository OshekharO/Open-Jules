import assert from 'node:assert/strict';
import nacl from 'tweetnacl';
import { blake2b } from 'blakejs';

import { onRequestPost as setup } from '../functions/api/setup.js';
import { onRequestPost as run } from '../functions/api/run.js';
import { onRequestPost as runStatus } from '../functions/api/run-status.js';
import { onRequestPost as listRepos } from '../functions/api/repos.js';
import { base64ToBytes, bytesToBase64 } from '../functions/api/_lib/http.js';
import { DEFAULT_GEMINI_MODEL, WORKFLOW_PATH, WORKFLOW_YAML } from '../functions/api/_lib/workflow.js';

const TOKEN = 'github_pat_test_token';
const GEMINI_KEY = 'AIza-test-gemini-key';
const recipient = nacl.box.keyPair();

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function installGithubMock({ fileExists = true, missingBranch = null } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const method = init.method ?? 'GET';
    calls.push({ href, method, body: init.body, headers: init.headers });

    if (href.includes('/heads/')) {
      const name = decodeURIComponent(href.split('/heads/')[1]);
      if (name === missingBranch) {
        return jsonResponse({ message: 'Not Found' }, 404);
      }
      return jsonResponse({ name, commit: { sha: 'abc123' } });
    }
    if (href.endsWith('/repos/acme/widgets')) {
      return jsonResponse({ default_branch: 'main' });
    }
    if (href.endsWith('/actions/secrets/public-key')) {
      return jsonResponse({ key_id: 'kid-1', key: bytesToBase64(recipient.publicKey) });
    }
    if (href.endsWith('/actions/secrets/GEMINI_API_KEY')) {
      return new Response(null, { status: 204 });
    }
    if (href.endsWith('/dispatches')) {
      return new Response(null, { status: 204 });
    }
    if (href.includes('/contents/' + WORKFLOW_PATH)) {
      if (method === 'GET') {
        return fileExists
          ? jsonResponse({ sha: 'abc123' })
          : jsonResponse({ message: 'Not Found' }, 404);
      }
      return jsonResponse({ content: { sha: 'newsha' } }, 201);
    }
    return jsonResponse({ message: `unexpected call: ${method} ${href}` }, 500);
  };
  return calls;
}

function installRunListMock(runs) {
  const calls = [];
  globalThis.fetch = async (url) => {
    const href = String(url);
    calls.push({ href });

    if (href.includes('/actions/workflows/jules-web-agent.yml/runs')) {
      return jsonResponse({ workflow_runs: runs });
    }

    const single = /\/actions\/runs\/(\d+)$/.exec(href);
    if (single) {
      const run = runs.find((item) => item.id === Number(single[1]));
      return run ? jsonResponse(run) : jsonResponse({ message: 'Not Found' }, 404);
    }

    return jsonResponse({ message: `unexpected call: ${href}` }, 500);
  };
  return calls;
}

async function post(handler, payload) {
  const request = new Request('http://localhost/api/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const response = await handler({ request });
  return { status: response.status, data: await response.json() };
}

function openSealed(sealed) {
  const ephemeralPublicKey = sealed.subarray(0, nacl.box.publicKeyLength);
  const encrypted = sealed.subarray(nacl.box.publicKeyLength);
  const input = new Uint8Array(ephemeralPublicKey.length + recipient.publicKey.length);
  input.set(ephemeralPublicKey, 0);
  input.set(recipient.publicKey, ephemeralPublicKey.length);
  const nonce = blake2b(input, undefined, nacl.box.nonceLength);
  const opened = nacl.box.open(encrypted, nonce, ephemeralPublicKey, recipient.secretKey);
  assert.ok(opened, 'secret value did not decrypt');
  return new TextDecoder().decode(opened);
}

// Repo listing: GitHub payload is mapped for the selector.
{
  const calls = [];
  globalThis.fetch = async (url) => {
    const href = String(url);
    calls.push(href);
    return jsonResponse([
      {
        id: 42,
        name: 'widgets',
        full_name: 'acme/widgets',
        owner: { login: 'acme' },
        private: true,
        default_branch: 'main',
        html_url: 'https://github.com/acme/widgets',
        archived: false,
      },
    ]);
  };

  const result = await post(listRepos, { userToken: TOKEN });
  assert.equal(result.status, 200);
  assert.equal(result.data.repos.length, 1);
  assert.deepEqual(result.data.repos[0], {
    id: 42,
    name: 'widgets',
    fullName: 'acme/widgets',
    owner: 'acme',
    private: true,
    defaultBranch: 'main',
    htmlUrl: 'https://github.com/acme/widgets',
    archived: false,
  });
  assert.ok(calls[0].includes('/user/repos?'), 'repo listing must call /user/repos');
  assert.ok(calls[0].includes('per_page=100'), 'repo listing must request 100 per page');

  console.log('repo listing OK');
}

// Setup: existing workflow file, so the PUT must carry the sha.
{
  const calls = installGithubMock({ fileExists: true });
  const result = await post(setup, {
    repo: 'acme/widgets',
    userToken: TOKEN,
    geminiKey: GEMINI_KEY,
  });

  assert.equal(result.status, 200);
  assert.equal(result.data.ok, true);
  assert.equal(result.data.defaultBranch, 'main');
  assert.deepEqual(result.data.steps, { secret: 'updated', workflow: 'updated' });

  const secretCall = calls.find((call) => call.href.endsWith('/actions/secrets/GEMINI_API_KEY'));
  assert.equal(secretCall.method, 'PUT');
  const secretPayload = JSON.parse(secretCall.body);
  assert.equal(secretPayload.key_id, 'kid-1');
  assert.equal(openSealed(base64ToBytes(secretPayload.encrypted_value)), GEMINI_KEY);

  const putCall = calls.find((call) => call.method === 'PUT' && call.href.includes('/contents/'));
  const putPayload = JSON.parse(putCall.body);
  assert.equal(putPayload.branch, 'main');
  assert.equal(putPayload.sha, 'abc123');
  assert.equal(new TextDecoder().decode(base64ToBytes(putPayload.content)), WORKFLOW_YAML);

  const serialized = JSON.stringify(result.data);
  assert.ok(!serialized.includes(TOKEN), 'response leaked the GitHub token');
  assert.ok(!serialized.includes(GEMINI_KEY), 'response leaked the Gemini key');

  for (const call of calls) {
    const headers = new Headers(call.headers);
    assert.equal(headers.get('user-agent'), 'jules-web', 'GitHub request is missing a User-Agent');
    assert.equal(headers.get('authorization'), `Bearer ${TOKEN}`);
  }

  console.log('setup with existing file OK');
}

// Setup: no workflow file yet, so the PUT must omit the sha.
{
  const calls = installGithubMock({ fileExists: false });
  const result = await post(setup, {
    repo: 'acme/widgets',
    userToken: TOKEN,
    geminiKey: GEMINI_KEY,
  });

  assert.equal(result.status, 200);
  assert.deepEqual(result.data.steps, { secret: 'updated', workflow: 'created' });
  const putCall = calls.find((call) => call.method === 'PUT' && call.href.includes('/contents/'));
  assert.equal('sha' in JSON.parse(putCall.body), false, 'new file must not send a sha');

  console.log('setup with new file OK');
}

// GitHub 404 must surface as a 404 with a hint, not an opaque 502 gateway page.
{
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const method = init.method ?? 'GET';
    if (method === 'GET' && href.includes('/repos/acme/widgets')) {
      return jsonResponse({ message: 'Not Found' }, 404);
    }
    return jsonResponse({ message: `unexpected call: ${method} ${href}` }, 500);
  };
  try {
    const result = await post(setup, {
      repo: 'acme/widgets',
      userToken: TOKEN,
      geminiKey: GEMINI_KEY,
    });
    assert.equal(result.status, 404);
    assert.equal(result.data.ok, false);
    assert.equal(result.data.githubStatus, 404);
    assert.match(result.data.hint, /could not find|access/i);
  } finally {
    globalThis.fetch = originalFetch;
  }

  console.log('setup 404 passthrough OK');
}

// GitHub 403 on the Actions public key must include the app install hint.
{
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const method = init.method ?? 'GET';
    if (method === 'GET' && href.includes('/actions/secrets/public-key')) {
      return jsonResponse({ message: 'Resource not accessible by integration' }, 403);
    }
    if (method === 'GET' && href.includes('/repos/acme/widgets') && !href.includes('/actions/')) {
      return jsonResponse({ default_branch: 'main' });
    }
    return jsonResponse({ message: `unexpected call: ${method} ${href}` }, 500);
  };
  try {
    const result = await post(setup, {
      repo: 'acme/widgets',
      userToken: TOKEN,
      geminiKey: GEMINI_KEY,
    });
    assert.equal(result.status, 403);
    assert.equal(result.data.ok, false);
    assert.equal(result.data.githubStatus, 403);
    assert.match(result.data.hint, /jules-web-cf\/installations\/new/);
  } finally {
    globalThis.fetch = originalFetch;
  }

  console.log('setup 403 install hint OK');
}

// Run: workflow_dispatch answers 204.
{
  const calls = installGithubMock({ fileExists: true });
  const result = await post(run, {
    repo: 'acme/widgets',
    prompt: 'Add a setup section to the README',
    userToken: TOKEN,
  });

  assert.equal(result.status, 200);
  assert.equal(result.data.ok, true);
  assert.equal(result.data.ref, 'main');
  assert.equal(result.data.model, DEFAULT_GEMINI_MODEL);
  assert.equal(result.data.branch, null);

  const dispatch = calls.find((call) => call.method === 'POST' && call.href.endsWith('/dispatches'));
  const payload = JSON.parse(dispatch.body);
  assert.equal(payload.ref, 'main');
  assert.equal(payload.inputs.user_prompt, 'Add a setup section to the README');
  assert.equal(payload.inputs.language, 'en', 'defaults to English');
  assert.equal(result.data.language, 'en');
  assert.equal('gemini_model' in payload.inputs, false, 'blank model must use the workflow default');
  assert.equal('branch' in payload.inputs, false, 'blank branch must open a new PR');

  console.log('run dispatch OK');
}

// Run: an explicit model is forwarded to the workflow.
{
  const calls = installGithubMock({ fileExists: true });
  const result = await post(run, {
    repo: 'acme/widgets',
    prompt: 'hello',
    model: 'gemini-3.8-flash',
    userToken: TOKEN,
  });

  assert.equal(result.status, 200);
  assert.equal(result.data.model, 'gemini-3.8-flash');

  const dispatch = calls.find((call) => call.method === 'POST' && call.href.endsWith('/dispatches'));
  const payload = JSON.parse(dispatch.body);
  assert.equal(payload.inputs.gemini_model, 'gemini-3.8-flash');

  console.log('run with model OK');

// Run: an explicit language is forwarded to the workflow.
{
  const calls = installGithubMock({ fileExists: true });
  const result = await post(run, {
    repo: 'acme/widgets',
    prompt: 'bonjour',
    language: 'ru',
    userToken: TOKEN,
  });

  assert.equal(result.status, 200);
  assert.equal(result.data.language, 'ru');

  const dispatch = calls.find((call) => call.method === 'POST' && call.href.endsWith('/dispatches'));
  const payload = JSON.parse(dispatch.body);
  assert.equal(payload.inputs.language, 'ru');

  console.log('run with language OK');
}

// Run: an unsupported language is rejected before any GitHub call.
{
  const calls = installGithubMock({ fileExists: true });
  const result = await post(run, {
    repo: 'acme/widgets',
    prompt: 'hello',
    language: 'fr',
    userToken: TOKEN,
  });

  assert.equal(result.status, 400);
  assert.match(result.data.error, /Language must be one of/);
  assert.equal(calls.length, 0, 'invalid language must not call GitHub');

  console.log('run rejects bad language OK');
}
}

// Run: an existing branch is updated instead of opening a new PR.
{
  const calls = installGithubMock({ fileExists: true });
  const result = await post(run, {
    repo: 'acme/widgets',
    prompt: 'fix the typo',
    branch: 'jules/run-43373690604',
    userToken: TOKEN,
  });

  assert.equal(result.status, 200);
  assert.equal(result.data.branch, 'jules/run-43373690604');

  const dispatch = calls.find((call) => call.method === 'POST' && call.href.endsWith('/dispatches'));
  const payload = JSON.parse(dispatch.body);
  assert.equal(payload.ref, 'main', 'workflow file must come from the default branch');
  assert.equal(payload.inputs.branch, 'jules/run-43373690604');

  console.log('run updates branch OK');
}

// Run: a branch that no longer exists opens a fresh branch instead of failing.
{
  const calls = installGithubMock({ missingBranch: 'jules/gone' });
  const result = await post(run, {
    repo: 'acme/widgets',
    prompt: 'start over',
    branch: 'jules/gone',
    userToken: TOKEN,
  });

  assert.equal(result.status, 200);
  assert.equal(result.data.ok, true);
  assert.equal(result.data.branch, null, 'reports that a new branch will be used');

  const branchCheck = calls.find((call) => call.href.includes('/heads/'));
  assert.equal(branchCheck?.method, 'GET', 'checks whether the update branch exists');

  const dispatch = calls.find((call) => call.method === 'POST' && call.href.endsWith('/dispatches'));
  const payload = JSON.parse(dispatch.body);
  assert.equal('branch' in payload.inputs, false, 'omits the stale branch from the dispatch');

  console.log('run falls back when branch is missing OK');
}

// Run: malformed branch names are rejected before any GitHub call.
{
  const calls = installGithubMock({ fileExists: true });
  for (const branch of ['bad branch', '..', '-nope', 'trailing/', 'refs/heads/main']) {
    const result = await post(run, {
      repo: 'acme/widgets',
      prompt: 'hello',
      branch,
      userToken: TOKEN,
    });
    assert.equal(result.status, 400, `branch ${branch} must be rejected`);
  }
  assert.equal(calls.length, 0, 'invalid branch must not call GitHub');

  console.log('run rejects bad branch OK');
}

// Run: the default branch cannot be used as the update target.
{
  const calls = installGithubMock({ fileExists: true });
  const result = await post(run, {
    repo: 'acme/widgets',
    prompt: 'hello',
    branch: 'main',
    userToken: TOKEN,
  });

  assert.equal(result.status, 400);
  assert.match(result.data.error, /must differ from the default branch/);
  assert.equal(calls.length, 1, 'only repository metadata is read before the rejection');

  console.log('run rejects default branch OK');
}

// Run: a malformed model is rejected before any GitHub call.
{
  const calls = installGithubMock({ fileExists: true });
  const result = await post(run, {
    repo: 'acme/widgets',
    prompt: 'hello',
    model: 'gemini 2.5 pro',
    userToken: TOKEN,
  });

  assert.equal(result.status, 400);
  assert.match(result.data.error, /Model must use only/);
  assert.equal(calls.length, 0);

  console.log('run rejects bad model OK');
}

// Run: a GitHub 403 body must reach the client unchanged.
{
  globalThis.fetch = async () =>
    jsonResponse(
      {
        message:
          'Refusing to allow a Personal Access Token to create or update workflow without `workflow` scope',
      },
      403,
    );

  const result = await post(run, {
    repo: 'acme/widgets',
    prompt: 'hello',
    userToken: TOKEN,
  });

  assert.equal(result.status, 403);
  assert.equal(result.data.ok, false);
  assert.equal(result.data.githubStatus, 403);
  assert.match(result.data.githubBody, /workflow` scope/);
  assert.match(result.data.hint, /denied/);

  console.log('run 403 passthrough OK');
}

const RUN_IN_PROGRESS = {
  id: 43373690605,
  status: 'in_progress',
  conclusion: null,
  event: 'workflow_dispatch',
  head_branch: 'main',
  display_title: 'Add a setup section to the README',
  html_url: 'https://github.com/acme/widgets/actions/runs/43373690605',
  created_at: '2026-11-13T06:40:00Z',
  updated_at: '2026-11-13T06:40:05Z',
};

// Run status: the newest dispatched run after the dispatch timestamp wins.
{
  const calls = installRunListMock([
    RUN_IN_PROGRESS,
    { ...RUN_IN_PROGRESS, id: 43373690600, created_at: '2026-11-13T06:00:00Z' },
  ]);

  const result = await post(runStatus, {
    repo: 'acme/widgets',
    userToken: TOKEN,
    since: '2026-11-13T06:39:00Z',
    branch: 'main',
  });

  assert.equal(result.status, 200);
  assert.equal(result.data.run.id, RUN_IN_PROGRESS.id);
  assert.equal(result.data.run.status, 'in_progress');
  assert.equal(result.data.run.headBranch, 'main');
  assert.equal(result.data.run.htmlUrl, RUN_IN_PROGRESS.html_url);
  assert.equal(calls.length, 1);
  assert.match(calls[0].href, /per_page=30/);
  assert.match(calls[0].href, /event=workflow_dispatch/);
  assert.match(calls[0].href, /branch=main/);
  assert.ok(
    !JSON.stringify(result.data).includes(TOKEN),
    'run status response leaked the GitHub token',
  );

  console.log('run status finds the dispatched run OK');
}

// Run status: a run from before the dispatch does not match.
{
  installRunListMock([{ ...RUN_IN_PROGRESS, created_at: '2026-11-13T05:00:00Z' }]);

  const result = await post(runStatus, {
    repo: 'acme/widgets',
    userToken: TOKEN,
    since: '2026-11-13T06:39:00Z',
  });

  assert.equal(result.status, 200);
  assert.equal(result.data.run, null);

  console.log('run status ignores older runs OK');
}

// Run status: the branch filter is applied locally as well as in the query.
{
  installRunListMock([{ ...RUN_IN_PROGRESS, head_branch: 'other' }]);

  const result = await post(runStatus, {
    repo: 'acme/widgets',
    userToken: TOKEN,
    since: '2026-11-13T06:39:00Z',
    branch: 'main',
  });

  assert.equal(result.data.run, null);

  console.log('run status filters by branch OK');
}

// Run status: a known run id reads that run directly.
{
  const calls = installRunListMock([{ ...RUN_IN_PROGRESS, status: 'completed', conclusion: 'success' }]);

  const result = await post(runStatus, {
    repo: 'acme/widgets',
    userToken: TOKEN,
    runId: 43373690605,
  });

  assert.equal(result.status, 200);
  assert.equal(result.data.run.status, 'completed');
  assert.equal(result.data.run.conclusion, 'success');
  assert.equal(calls.length, 1);
  assert.match(calls[0].href, /\/actions\/runs\/43373690605$/);

  console.log('run status by id OK');
}

// Run status: malformed payloads are rejected before any GitHub call.
{
  const calls = installRunListMock([]);

  for (const payload of [
    { repo: 'acme/widgets', userToken: TOKEN },
    { repo: 'acme/widgets', userToken: TOKEN, since: 'not-a-date' },
    { repo: 'acme/widgets', userToken: TOKEN, runId: 0 },
    { repo: 'acme/widgets', userToken: TOKEN, runId: 'abc' },
    { repo: 'acme', userToken: TOKEN, since: '2026-11-13T06:39:00Z' },
  ]) {
    const result = await post(runStatus, payload);
    assert.equal(result.status, 400, `payload must be rejected: ${JSON.stringify(payload)}`);
  }

  assert.equal(calls.length, 0, 'invalid payloads must not call GitHub');

  // A syntactically valid request without a credential is an auth error.
  {
    const anonymous = await post(runStatus, {
      repo: 'acme/widgets',
      since: '2026-11-13T06:39:00Z',
    });
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.data.authRequired, true);
  }

  console.log('run status validation OK');
}

// Run status: a GitHub 403 body must reach the client unchanged.
{
  globalThis.fetch = async () =>
    jsonResponse({ message: 'Resource not accessible by integration' }, 403);

  const result = await post(runStatus, {
    repo: 'acme/widgets',
    userToken: TOKEN,
    since: '2026-11-13T06:39:00Z',
  });

  assert.equal(result.status, 403);
  assert.equal(result.data.ok, false);
  assert.equal(result.data.githubStatus, 403);
  assert.match(result.data.githubBody, /not accessible/);
  assert.match(result.data.hint, /denied|access/);

  console.log('run status 403 passthrough OK');
}

console.log('api verification complete');