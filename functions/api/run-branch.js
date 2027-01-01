import { authFailure, resolveGithubToken } from './_lib/auth.js';
import {
  fail,
  githubFailure,
  githubFetch,
  handleRoute,
  json,
  parseRepoSlug,
  readJson,
} from './_lib/http.js';

/**
 * Resolves the branch and pull request for a finished run without downloading
 * the workflow artifact. Used as a fallback when the summary cannot be loaded,
 * so the chat still remembers the branch a previous run created.
 */
async function onRequestPostRaw(context) {
  const body = await readJson(context.request);
  if (!body) {
    return fail('Expected a JSON body with { repo, runId, userToken, branch? }.', 400);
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

  const repoPath = `/repos/${slug.owner}/${slug.name}`;
  const repoResponse = await githubFetch(token, repoPath);
  if (!repoResponse.ok) return githubFailure('read repository metadata', repoResponse);
  const repo = await repoResponse.json();
  const defaultValue = repo.default_branch;

  const requested = typeof body.branch === 'string' ? body.branch.trim() : '';
  // New branches are named after the run; updating one uses the dispatched branch.
  const branch =
    requested && requested !== defaultValue ? requested : `jules/run-${runId}`;

  const pullsResponse = await githubFetch(token, `${repoPath}/pulls?state=all&per_page=100`);
  if (!pullsResponse.ok) return githubFailure('list pull requests', pullsResponse);

  const pulls = await pullsResponse.json().catch(() => []);
  const pull = Array.isArray(pulls)
    ? pulls.find((item) => item?.head?.ref === branch)
    : null;

  if (!pull) return json({ ok: true, branch: null, prNumber: null, prUrl: null });

  return json({
    ok: true,
    branch,
    prNumber: pull.number,
    prUrl: pull.html_url,
  });
}

export const onRequestPost = handleRoute(onRequestPostRaw);