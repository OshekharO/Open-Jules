import assert from 'node:assert/strict';

import { onRequestPost as runBranch } from '../functions/api/run-branch.js';

const TOKEN = 'github_pat_test_token';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function installGithubMock(pulls) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const method = init.method ?? 'GET';
    calls.push({ href, method });

    if (href.endsWith('/repos/acme/widgets')) {
      return jsonResponse({ default_branch: 'main' });
    }
    if (href.includes('/pulls?')) {
      return jsonResponse(pulls);
    }
    return jsonResponse({ message: `unexpected call: ${method} ${href}` }, 500);
  };
  return calls;
}

async function post(payload) {
  const request = new Request('http://localhost/api/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const response = await runBranch({ request });
  return { status: response.status, data: await response.json() };
}

// An explicit branch is resolved through its pull request.
{
  installGithubMock([
    { number: 42, html_url: 'https://github.com/acme/widgets/pull/42', head: { ref: 'jules/run-111' } },
  ]);
  const result = await post({
    repo: 'acme/widgets',
    runId: 111,
    userToken: TOKEN,
    branch: 'jules/run-111',
  });
  assert.equal(result.status, 200);
  assert.equal(result.data.ok, true);
  assert.equal(result.data.branch, 'jules/run-111');
  assert.equal(result.data.prNumber, 42);
  assert.equal(result.data.prUrl, 'https://github.com/acme/widgets/pull/42');
  console.log('run branch explicit OK');
}

// An empty branch falls back to the deterministic jules/run-<id> name.
{
  installGithubMock([
    { number: 42, html_url: 'https://github.com/acme/widgets/pull/42', head: { ref: 'jules/run-111' } },
  ]);
  const result = await post({
    repo: 'acme/widgets',
    runId: 111,
    userToken: TOKEN,
    branch: '',
  });
  assert.equal(result.status, 200);
  assert.equal(result.data.branch, 'jules/run-111');
  assert.equal(result.data.prNumber, 42);
  console.log('run branch deterministic fallback OK');
}

// The default branch is never used as an update target; the deterministic
// branch name is tried instead.
{
  installGithubMock([
    { number: 42, html_url: 'https://github.com/acme/widgets/pull/42', head: { ref: 'jules/run-111' } },
  ]);
  const result = await post({
    repo: 'acme/widgets',
    runId: 111,
    userToken: TOKEN,
    branch: 'main',
  });
  assert.equal(result.status, 200);
  assert.equal(result.data.branch, 'jules/run-111');
  console.log('run branch default fallback OK');
}

// Without a matching pull request there is no branch to reuse.
{
  installGithubMock([
    { number: 43, html_url: 'https://github.com/acme/widgets/pull/43', head: { ref: 'jules/run-999' } },
  ]);
  const result = await post({
    repo: 'acme/widgets',
    runId: 111,
    userToken: TOKEN,
    branch: '',
  });
  assert.equal(result.status, 200);
  assert.equal(result.data.branch, null);
  assert.equal(result.data.prNumber, null);
  console.log('run branch no PR OK');
}

// Invalid payloads are rejected before touching GitHub.
{
  const calls = installGithubMock([]);
  for (const payload of [
    { repo: 'acme/widgets', runId: 0, userToken: TOKEN },
    { repo: 'not-a-repo', runId: 1, userToken: TOKEN },
    { repo: 'acme/widgets', runId: 0, userToken: TOKEN },
    { repo: 'not-a-repo', runId: 1, userToken: TOKEN },
  ]) {
    const result = await post(payload);
    assert.equal(result.status, 400, `payload ${JSON.stringify(payload)} must be rejected`);
  }

  // An empty token is only invalid when there is no session to fall back to.
  {
    const anonymous = await post({
      repo: 'acme/widgets',
      runId: 1,
      userToken: '',
    });
    assert.equal(anonymous.status, 401);
  }

  assert.equal(calls.length, 0, 'invalid payload must not call GitHub');
  assert.equal(calls.length, 0, 'invalid payload must not call GitHub');
  console.log('run branch validation OK');
}

console.log('RUN BRANCH TEST PASSED');