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
const meta = { branch: 'jules/run-123', committed: true, prNumber: 42, prUrl: 'https://github.com/acme/repo/pull/42' };
const zip = buildZip([
  ['gemini-response.md', new TextEncoder().encode(summary)],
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
  ['gemini-response.md', new TextEncoder().encode(summary)],
  ['run-meta.json', new TextEncoder().encode(JSON.stringify(meta))],
]);
const deflateEntries = await readZipEntries(new Uint8Array(deflateZip));
assert.equal(decoder.decode(deflateEntries.get('gemini-response.md')), summary);
assert.deepEqual(JSON.parse(decoder.decode(deflateEntries.get('run-meta.json'))), meta);

const originalFetch = globalThis.fetch;
const archiveCalls = [];
globalThis.fetch = async (url, init) => {
  if (String(url).includes('/actions/runs/1/artifacts')) {
    return new Response(JSON.stringify({
      artifacts: [{ name: 'jules-web-run', archive_download_url: 'https://example.com/run.zip' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (String(url) === 'https://example.com/run.zip') {
    archiveCalls.push(init?.headers);
    return new Response(zip, { status: 200 });
  }
  throw new Error(`Unexpected fetch: ${url}`);
};

const response = await onRequestPost({
  request: { json: async () => ({ repo: 'acme/widget', runId: 1, userToken: 'token' }) },
});
const body = await response.json();
assert.equal(response.status, 200);
assert.equal(body.ok, true);
assert.equal(body.summary, summary);
assert.equal(body.meta.branch, 'jules/run-123');
assert.equal(body.meta.prNumber, 42);
  assert.equal(
    archiveCalls.length,
    1,
    'artifact is downloaded once',
  );
  const archiveHeaders = archiveCalls[0] || {};
  assert(
    !archiveHeaders.authorization && !archiveHeaders.Authorization,
    'artifact download must not forward the GitHub token',
  );

// Fallback: no run-meta.json at all, but the run's head branch has a PR.
const fallbackZip = buildZip([['gemini-response.md', new TextEncoder().encode(summary)]]);

globalThis.fetch = async (url) => {
  const value = String(url);
  if (value.includes('/actions/runs/2/artifacts')) {
    return new Response(JSON.stringify({
      artifacts: [{ name: 'jules-web-run', archive_download_url: 'https://example.com/run2.zip' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (value === 'https://example.com/run2.zip') {
    return new Response(fallbackZip, { status: 200 });
  }
  if (value.includes('/pulls?')) {
    return new Response(JSON.stringify([
      { number: 77, html_url: 'https://github.com/acme/widget/pull/77', head: { ref: 'jules/run-456' } },
    ]), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  throw new Error(`Unexpected fetch: ${value}`);
};

const fallbackResponse = await onRequestPost({
  request: {
    json: async () => ({
      repo: 'acme/widget',
      runId: 2,
      userToken: 'token',
      branch: 'jules/run-456',
    }),
  },
});
const fallbackBody = await fallbackResponse.json();
assert.equal(fallbackResponse.status, 200);
assert.equal(fallbackBody.summary, summary);
assert.equal(fallbackBody.meta.prNumber, 77, 'fallback fills prNumber from the branch PR');
assert.equal(
  fallbackBody.meta.prUrl,
  'https://github.com/acme/widget/pull/77',
  'fallback fills prUrl from the branch PR',
);

// Existing PR URL in metadata must short-circuit the extra lookup.
globalThis.fetch = async (url) => {
  const value = String(url);
  if (value.includes('/actions/runs/3/artifacts')) {
    return new Response(JSON.stringify({
      artifacts: [{ name: 'jules-web-run', archive_download_url: 'https://example.com/run3.zip' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (value === 'https://example.com/run3.zip') {
    return new Response(buildZip([
      ['gemini-response.md', new TextEncoder().encode(summary)],
      ['run-meta.json', new TextEncoder().encode(JSON.stringify({
        branch: 'jules/run-789', committed: true, prNumber: 88, prUrl: 'https://github.com/acme/widget/pull/88',
      }))],
    ]), { status: 200 });
  }
  if (value.includes('/pulls?')) throw new Error('Should not query pulls when metadata has a PR');
  throw new Error(`Unexpected fetch: ${value}`);
};

const shortCircuitResponse = await onRequestPost({
  request: {
    json: async () => ({ repo: 'acme/widget', runId: 3, userToken: 'token', branch: 'jules/run-789' }),
  },
});
const shortCircuitBody = await shortCircuitResponse.json();
assert.equal(shortCircuitBody.meta.prNumber, 88, 'keeps metadata PR number');
assert.equal(
  shortCircuitBody.meta.prUrl,
  'https://github.com/acme/widget/pull/88',
  'keeps metadata PR url',
);

// The workflow branch in run-meta.json is authoritative when it has no PR URL.
globalThis.fetch = async (url) => {
  const value = String(url);
  if (value.includes('/actions/runs/4/artifacts')) {
    return new Response(JSON.stringify({
      artifacts: [{ name: 'jules-web-run', archive_download_url: 'https://example.com/run4.zip' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (value === 'https://example.com/run4.zip') {
    return new Response(buildZip([
      ['gemini-response.md', new TextEncoder().encode(summary)],
      ['run-meta.json', new TextEncoder().encode(JSON.stringify({
        branch: 'jules/run-999', committed: true, prNumber: null, prUrl: null,
      }))],
    ]), { status: 200 });
  }
  if (value.includes('/pulls?')) {
    return new Response(JSON.stringify([
      { number: 78, html_url: 'https://github.com/acme/widget/pull/78', head: { ref: 'jules/run-999' } },
    ]), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  throw new Error(`Unexpected fetch: ${value}`);
};

const metaBranchResponse = await onRequestPost({
  request: {
    json: async () => ({
      repo: 'acme/widget',
      runId: 4,
      userToken: 'token',
      branch: 'main',
    }),
  },
});
const metaBranchBody = await metaBranchResponse.json();
assert.equal(metaBranchResponse.status, 200);
assert.equal(metaBranchBody.meta.prNumber, 78, 'falls back to the PR for the workflow branch');
assert.equal(
  metaBranchBody.meta.prUrl,
  'https://github.com/acme/widget/pull/78',
  'falls back to the PR URL for the workflow branch',
);

globalThis.fetch = originalFetch;
console.log('ZIP AND SUMMARY TEST PASSED');