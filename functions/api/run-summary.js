import {
  fail,
  githubFailure,
  githubFetch,
  handleRoute,
  json,
  parseRepoSlug,
  readJson,
  requireToken,
} from './_lib/http.js';
import { MAX_ARCHIVE_BYTES, readZipEntries } from './_lib/zip.js';

const ARTIFACT_NAME = 'jules-web-run';
const SUMMARY_PATH = 'gemini-response.md';
const META_PATH = 'run-meta.json';

async function onRequestPostRaw(context) {
  const body = await readJson(context.request);
  if (!body) {
    return fail('Expected a JSON body with { repo, runId, userToken }.', 400);
  }

  const slug = parseRepoSlug(body.repo);
  if (!slug) return fail('repo must use the "owner/name" form.', 400);

  const token = requireToken(body.userToken);
  if (!token) return fail('Missing GitHub token.', 400);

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

  // The archive URL redirects to pre-signed storage, which rejects GitHub's
  // bearer token; send no credentials to it.
  const archiveResponse = await fetch(artifact.archive_download_url, {
    headers: {
      accept: '*/*',
      'user-agent': 'jules-web',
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

  const meta = await resolvePullRequest(
    slug,
    repoPath,
    token,
    decodeMeta(entries, META_PATH),
    branch,
  );

  return json({
    ok: true,
    summary: decodeEntry(entries, SUMMARY_PATH),
    meta,
  });
}

/**
 * Falls back to the pull request for the run's head branch when the workflow
 * metadata is missing or has no PR URL (for example an older workflow version).
 */
async function resolvePullRequest(slug, repoPath, token, meta, branch) {
  const resolved = meta && typeof meta === 'object' ? { ...meta } : {};
  if (resolved.prUrl) return resolved;

  const headBranch = resolved.branch || branch;
  if (!headBranch) return resolved;

  const response = await githubFetch(token, `${repoPath}/pulls?state=all&per_page=100`);
  if (!response.ok) return resolved;

  const pulls = await response.json().catch(() => []);
  const pull = Array.isArray(pulls)
    ? pulls.find((item) => item?.head?.ref === headBranch)
    : null;
  if (!pull) return resolved;

  return {
    ...resolved,
    prNumber: pull.number,
    prUrl: pull.html_url,
  };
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