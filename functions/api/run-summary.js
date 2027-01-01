import { authFailure, resolveGithubToken } from './_lib/auth.js';
import {
  fail,
  githubFetch,
  githubFailure,
  handleRoute,
  json,
  parseRepoSlug,
  readJson,
} from './_lib/http.js';
import { ensurePullRequest } from './_lib/pull-request.js';
import { MAX_ARCHIVE_BYTES, readZipEntries } from './_lib/zip.js';

const ARTIFACT_NAME = 'jules-web-run';
const SUMMARY_PATH = 'gemini-response.md';
const META_PATH = 'run-meta.json';

function archiveHeaders(archiveUrl, token) {
  try {
    const url = new URL(archiveUrl);
    if (url.hostname === 'api.github.com' || url.hostname === 'github.com') {
      return { authorization: `Bearer ${token}` };
    }
  } catch {
    // Treat unparseable URLs as pre-signed storage and send no credentials.
  }
  return {};
}

async function onRequestPostRaw(context) {
  const body = await readJson(context.request);
  if (!body) {
    return fail('Expected a JSON body with { repo, runId, userToken }.', 400);
  }

  const slug = parseRepoSlug(body.repo);
  if (!slug) return fail('repo must use the "owner/name" form.', 400);

  const resolved = await resolveGithubToken(context, body);
  if (!resolved.token) return authFailure(resolved);
  const token = resolved.token;

  const runId = Number(body.runId);
  if (!Number.isInteger(runId) || runId <= 0) {
    return fail('runId must be a positive integer.', 400);
  }

  const branch = typeof body.branch === 'string' ? body.branch.trim() : '';

  const repoPath = `/repos/${slug.owner}/${slug.name}`;
  const artifactsResponse = await githubFetch(
    token,
    `${repoPath}/actions/runs/${runId}/artifacts?per_page=100`,
  );
  if (!artifactsResponse.ok) {
    return githubFailure('list workflow artifacts', artifactsResponse);
  }

  const data = await artifactsResponse.json();
  const artifacts = Array.isArray(data.artifacts) ? data.artifacts : [];
  const artifact = artifacts.find((item) => item.name === ARTIFACT_NAME);
  if (!artifact?.archive_download_url) {
    return fail('This run has no captured response. Update the workflow and re-run setup.', 404);
  }

  // GitHub's API artifact endpoint requires a token. Its redirect target is a
  // pre-signed storage URL that rejects it, so only add credentials for API
  // hosts and leave pre-signed URLs unauthenticated.
  const archiveResponse = await fetch(artifact.archive_download_url, {
    headers: {
      accept: '*/*',
      'user-agent': 'jules-web',
      ...archiveHeaders(artifact.archive_download_url, token),
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!archiveResponse.ok) {
    return githubFailure('download the workflow artifact', archiveResponse);
  }

  const archiveBytes = new Uint8Array(await archiveResponse.arrayBuffer());
  if (archiveBytes.byteLength > MAX_ARCHIVE_BYTES) {
    return fail('The workflow artifact is too large.', 413, { step: 'read workflow artifact' });
  }

  let entries;
  try {
    entries = await readZipEntries(archiveBytes);
  } catch (error) {
    return fail('The workflow artifact is not a readable ZIP archive.', 422, {
      step: 'read workflow artifact',
    });
  }

  const summary = decodeEntry(entries, SUMMARY_PATH);
  const meta = decodeMeta(entries, META_PATH);
  const pr = await ensurePullRequest({
    token,
    repoPath,
    branch: meta?.branch || branch,
    meta,
    summary,
    runId,
  });

  return json({
    ok: true,
    summary,
    meta: { ...(meta || {}), ...pr },
  });
}

function decodeEntry(entries, path) {
  const bytes = entries.get(path);
  return bytes ? new TextDecoder().decode(bytes) : '';
}

function decodeMeta(entries, path) {
  const text = decodeEntry(entries, path);
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export const onRequestPost = handleRoute(onRequestPostRaw);