import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readZipEntries } from '../functions/api/_lib/zip.js';
import { onRequestPost } from '../functions/api/run-summary.js';

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const [name, data] of entries) {
    const nameBytes = new TextEncoder().encode(name);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, 0, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, data.length, true);
    view.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    chunks.push(local);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);
    central.push(centralHeader);

    offset += local.length;
  }

  const centralBytes = Buffer.concat(central.map((part) => Buffer.from(part)));
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralBytes.length, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return Buffer.concat([
    ...chunks.map((part) => Buffer.from(part)),
    centralBytes,
    eocd,
  ]);
}

const summary = '# Updated README\n\nAdded local setup steps.';
const summaryBytes = new TextEncoder().encode(summary);
const meta = { branch: 'jules/run-123', committed: true, prNumber: 42, prUrl: 'https://github.com/acme/widget/pull/42' };
const zip = buildZip([
  ['gemini-response.md', summaryBytes],
  ['run-meta.json', new TextEncoder().encode(JSON.stringify(meta))],
]);

const entries = await readZipEntries(new Uint8Array(zip));
const decoder = new TextDecoder();
assert.equal(decoder.decode(entries.get('gemini-response.md')), summary);
assert.deepEqual(JSON.parse(decoder.decode(entries.get('run-meta.json'))), meta);

function buildDeflateZip(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const [name, data] of entries) {
    const compressed = deflateRawSync(data);
    const nameBytes = new TextEncoder().encode(name);
    const local = new Uint8Array(30 + nameBytes.length + compressed.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, 8, true);
    view.setUint32(18, compressed.length, true);
    view.setUint32(22, data.length, true);
    view.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(compressed, 30 + nameBytes.length);
    chunks.push(local);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, compressed.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);
    central.push(centralHeader);

    offset += local.length;
  }

  const centralBytes = Buffer.concat(central.map((part) => Buffer.from(part)));
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralBytes.length, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return Buffer.concat([
    ...chunks.map((part) => Buffer.from(part)),
    centralBytes,
    eocd,
  ]);
}

const deflateZip = buildDeflateZip([
  ['gemini-response.md', summaryBytes],
  ['run-meta.json', new TextEncoder().encode(JSON.stringify(meta))],
]);
const deflateEntries = await readZipEntries(new Uint8Array(deflateZip));
assert.equal(decoder.decode(deflateEntries.get('gemini-response.md')), summary);
assert.deepEqual(JSON.parse(decoder.decode(deflateEntries.get('run-meta.json'))), meta);

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function artifactZip(runId, payload) {
  return buildZip([
    ['gemini-response.md', summaryBytes],
    ['run-meta.json', new TextEncoder().encode(JSON.stringify(payload))],
  ]);
}

const originalFetch = globalThis.fetch;

function parseBody(init) {
  if (!init?.body) return {};
  const raw = typeof init.body === 'string' ? init.body : JSON.stringify(init.body);
  return JSON.parse(raw);
}

function makeFetch({ runId, zipBody, pulls = [], createResponse, repoResponse }) {
  const posted = [];
  return {
    posted,
    fetch: async (url, init) => {
      const value = String(url);
      const method = init?.method || 'GET';

      if (value.includes(`/actions/runs/${runId}/artifacts`)) {
        return jsonResponse({
          artifacts: [{ name: 'jules-web-run', archive_download_url: `https://example.com/run${runId}.zip` }],
        });
      }
      if (value === `https://example.com/run${runId}.zip`) return new Response(zipBody, { status: 200 });
      if (value.includes('/pulls?')) return jsonResponse(pulls);
      if (value.endsWith('/pulls') && method === 'POST') {
        posted.push(parseBody(init));
        return createResponse || jsonResponse({ number: 99, html_url: 'https://github.com/acme/widget/pull/99' }, 201);
      }
      if (value.includes('/pulls/') && method === 'PATCH') {
        posted.push(parseBody(init));
        const patch = parseBody(init);
        const match = /\/pulls\/(\d+)$/.exec(value);
        const number = match ? Number(match[1]) : null;
        const existing = pulls.find((pull) => Number(pull.number) === number) || pulls[0];
        if (patch.state === 'open') {
          return jsonResponse({ ...existing, state: 'open' });
        }
        return jsonResponse({ ...existing, ...patch, state: 'open' });
      }
      if (value === 'https://api.github.com/repos/acme/widget') {
        return repoResponse || jsonResponse({ default_branch: 'main' });
      }
      throw new Error(`Unexpected fetch: ${method} ${value}`);
    },
  };
}

async function postRun({ runId, payload, branch, zipBody, pulls = [], createResponse, repoResponse }) {
  const mock = makeFetch({ runId, zipBody: zipBody || artifactZip(runId, payload), pulls, createResponse, repoResponse });
  globalThis.fetch = mock.fetch;
  const response = await onRequestPost({
    request: {
      json: async () => ({ repo: 'acme/widget', runId, userToken: 'token', branch }),
    },
  });
  return { response, body: await response.json(), posted: mock.posted };
}

// Pre-signed storage artifact downloads must not forward the GitHub token.
{
  const mock = makeFetch({ runId: 1, zipBody: zip, pulls: [] });
  globalThis.fetch = mock.fetch;
  const response = await onRequestPost({
    request: { json: async () => ({ repo: 'acme/widget', runId: 1, userToken: 'token' }) },
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.summary, summary);
  assert.equal(body.meta.branch, 'jules/run-123');
  assert.equal(body.meta.prNumber, 42);
  assert.equal(body.meta.prUrl, 'https://github.com/acme/widget/pull/42');
  assert.equal(mock.posted.length, 0, 'metadata PR short-circuits API calls');

  // The archive URL redirects to pre-signed storage, which rejects GitHub's
  // bearer token; send no credentials to it.
  const archiveCalls = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/actions/runs/1/artifacts')) {
      return jsonResponse({
        artifacts: [{ name: 'jules-web-run', archive_download_url: 'https://example.com/run.zip' }],
      });
    }
    if (String(url) === 'https://example.com/run.zip') {
      archiveCalls.push(init?.headers);
      return new Response(zip, { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  const archiveResponse = await onRequestPost({
    request: { json: async () => ({ repo: 'acme/widget', runId: 1, userToken: 'token' }) },
  });
  assert.equal(archiveResponse.status, 200);
  const archiveHeaders = archiveCalls[0] || {};
  assert(
    !archiveHeaders.authorization && !archiveHeaders.Authorization,
    'artifact download must not forward the GitHub token',
  );
}

// GitHub API artifact URLs require the user token; pre-signed storage URLs do not.
{
  const archiveCalls = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/actions/runs/1/artifacts')) {
      return jsonResponse({
        artifacts: [{
          name: 'jules-web-run',
          archive_download_url: 'https://api.github.com/repos/acme/widget/actions/artifacts/1/zip',
        }],
      });
    }
    if (String(url) === 'https://api.github.com/repos/acme/widget/actions/artifacts/1/zip') {
      archiveCalls.push(init?.headers);
      return new Response(zip, { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  const response = await onRequestPost({
    request: { json: async () => ({ repo: 'acme/widget', runId: 1, userToken: 'token' }) },
  });
  assert.equal(response.status, 200);
  assert.equal((archiveCalls[0] || {}).authorization, 'Bearer token');
}

// Fallback: no run-meta.json at all, but the run's head branch has a PR.
{
  const fallbackZip = buildZip([['gemini-response.md', summaryBytes]]);
  const result = await postRun({
    runId: 2,
    payload: null,
    branch: 'jules/run-456',
    zipBody: fallbackZip,
    pulls: [{
      number: 77,
      html_url: 'https://github.com/acme/widget/pull/77',
      state: 'open',
      head: { ref: 'jules/run-456' },
    }],
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.summary, summary);
  assert.equal(result.body.meta.prNumber, 77, 'fallback fills prNumber from the branch PR');
  assert.equal(
    result.body.meta.prUrl,
    'https://github.com/acme/widget/pull/77',
    'fallback fills prUrl from the branch PR',
  );
  assert.equal(result.posted.length, 1, 'existing PR body is refreshed');
  assert.equal(result.posted[0].body, result.body.summary + '\n\n---\n\nWorkflow run: https://github.com/acme/widget/actions/runs/2\n');
}

// Existing PR URL in metadata must short-circuit the extra lookup.
{
  const result = await postRun({
    runId: 3,
    payload: { branch: 'jules/run-789', committed: true, prNumber: 88, prUrl: 'https://github.com/acme/widget/pull/88' },
    branch: 'jules/run-789',
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.meta.prNumber, 88, 'keeps metadata PR number');
  assert.equal(
    result.body.meta.prUrl,
    'https://github.com/acme/widget/pull/88',
    'keeps metadata PR url',
  );
  assert.equal(result.posted.length, 0, 'metadata PR short-circuits API calls');
}

// The workflow branch in run-meta.json is authoritative when it has no PR URL.
{
  const result = await postRun({
    runId: 4,
    payload: { branch: 'jules/run-999', committed: true, prNumber: null, prUrl: null },
    branch: 'main',
    pulls: [{
      number: 78,
      html_url: 'https://github.com/acme/widget/pull/78',
      state: 'open',
      head: { ref: 'jules/run-999' },
    }],
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.meta.prNumber, 78, 'falls back to the PR for the workflow branch');
  assert.equal(
    result.body.meta.prUrl,
    'https://github.com/acme/widget/pull/78',
    'falls back to the PR URL for the workflow branch',
  );
  assert.equal(result.posted.length, 1, 'existing PR body is refreshed');
}

// No commit means no PR.
{
  const result = await postRun({
    runId: 5,
    payload: { branch: 'jules/run-5', committed: false, prNumber: null, prUrl: null },
    branch: 'jules/run-5',
    pulls: [],
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.summary, summary);
  assert.equal(result.body.meta.prNumber, null);
  assert.equal(result.body.meta.prUrl, null);
  assert.equal(result.body.meta.prSkipped, true, 'skips PR creation when there is no commit');
  assert.equal(result.posted.length, 0, 'no PR calls when there is no commit');
}

// Create the PR when the branch has none, using the metadata base branch.
{
  const result = await postRun({
    runId: 6,
    payload: {
      branch: 'jules/run-6',
      committed: true,
      prNumber: null,
      prUrl: null,
      title: 'Gemini CLI: Add tests',
      baseBranch: 'main',
    },
    branch: 'jules/run-6',
    pulls: [],
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.meta.prNumber, 99, 'creates the pull request');
  assert.equal(
    result.body.meta.prUrl,
    'https://github.com/acme/widget/pull/99',
    'returns the created pull request URL',
  );
  assert.equal(result.posted.length, 1, 'posts one pull request');
  assert.equal(result.posted[0].head, 'jules/run-6');
  assert.equal(result.posted[0].base, 'main');
  assert.equal(result.posted[0].title, 'Gemini CLI: Add tests');
  assert.match(result.posted[0].body, /Workflow run: https:\/\/github.com\/acme\/widget\/actions\/runs\/6/);
}

// A closed, unmerged PR for the same branch is reopened and updated.
{
  const result = await postRun({
    runId: 8,
    payload: {
      branch: 'jules/run-8',
      committed: true,
      prNumber: null,
      prUrl: null,
      title: 'Gemini CLI: Fix the typo',
      baseBranch: 'main',
    },
    branch: 'jules/run-8',
    pulls: [{
      number: 77,
      html_url: 'https://github.com/acme/widget/pull/77',
      state: 'closed',
      merged_at: null,
      head: { ref: 'jules/run-8' },
      title: 'old title',
      body: 'old body',
    }],
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.meta.prNumber, 77, 'reuses the closed PR number');
  assert.equal(
    result.body.meta.prUrl,
    'https://github.com/acme/widget/pull/77',
    'reuses the closed PR URL',
  );
  assert.equal(result.posted.length, 2, 'reopens then updates the PR');
  assert.equal(result.posted[0].state, 'open', 'first PATCH reopens the PR');
  assert.equal(result.posted[1].title, 'Gemini CLI: Fix the typo', 'second PATCH updates the title');
  assert.match(result.posted[1].body, /Workflow run: https:\/\/github.com\/acme\/widget\/actions\/runs\/8/);
}

// A merged PR is not reused; a new PR is created for the same branch.
{
  const result = await postRun({
    runId: 9,
    payload: {
      branch: 'jules/run-9',
      committed: true,
      prNumber: null,
      prUrl: null,
      title: 'Gemini CLI: Add a feature',
      baseBranch: 'main',
    },
    branch: 'jules/run-9',
    pulls: [{
      number: 78,
      html_url: 'https://github.com/acme/widget/pull/78',
      state: 'closed',
      merged_at: '2027-01-01T00:00:00Z',
      head: { ref: 'jules/run-9' },
      title: 'old title',
      body: 'old body',
    }],
    createResponse: jsonResponse({ number: 99, html_url: 'https://github.com/acme/widget/pull/99' }, 201),
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.meta.prNumber, 99, 'creates a new PR after a merge');
  assert.equal(
    result.body.meta.prUrl,
    'https://github.com/acme/widget/pull/99',
    'returns the new PR URL',
  );
  assert.equal(result.posted.length, 1, 'does not update the merged PR');
  assert.equal(result.posted[0].head, 'jules/run-9', 'creates the PR on the workflow branch');
}

// A failed default-branch lookup must not fail the summary.
{
  const result = await postRun({
    runId: 7,
    payload: { branch: 'jules/run-7', committed: true, prNumber: null, prUrl: null },
    branch: 'jules/run-7',
    pulls: [],
    repoResponse: jsonResponse({ message: 'boom' }, 500),
  });
  assert.equal(result.response.status, 200, 'summary still returns');
  assert.equal(result.body.summary, summary);
  assert.equal(result.body.meta.prNumber, null);
  assert.match(result.body.meta.prError, /Look up the default branch failed/);
}

globalThis.fetch = originalFetch;
console.log('ZIP AND SUMMARY TEST PASSED');