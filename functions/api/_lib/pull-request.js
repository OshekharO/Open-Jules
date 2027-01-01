import { githubFetch } from './http.js';

const MAX_ERROR_LENGTH = 500;

function truncate(value) {
  const clean = String(value || '').replace(/\s+/g, ' ').trim();
  return clean.length > MAX_ERROR_LENGTH ? `${clean.slice(0, MAX_ERROR_LENGTH)}...` : clean;
}

async function errorMessage(response) {
  const text = await response.text().catch(() => '');
  if (!text) return `HTTP ${response.status}`;
  try {
    const payload = JSON.parse(text);
    if (typeof payload?.message === 'string') return truncate(payload.message);
  } catch {
    // Fall through to the raw body.
  }
  return truncate(text);
}

function buildBody({ summary, runId, repoPath, meta }) {
  const repo = repoPath.replace(/^\/repos\//, '');
  const parts = [];
  if (summary?.trim()) parts.push(summary.trim());
  parts.push('---');
  parts.push(`Workflow run: https://github.com/${repo}/actions/runs/${runId}`);
  if (meta?.commitSha) parts.push(`Commit: ${meta.commitSha}`);
  return `${parts.join('\n\n')}\n`;
}

async function findPullRequests({ token, repoPath, branch }) {
  const response = await githubFetch(token, `${repoPath}/pulls?state=all&per_page=100`);
  if (!response.ok) return { error: await errorMessage(response) };

  const pulls = await response.json().catch(() => []);
  if (!Array.isArray(pulls)) return { error: 'Unexpected pull request response.' };

  return { pulls: pulls.filter((pull) => pull?.head?.ref === branch) };
}

async function getDefaultBranch({ token, repoPath }) {
  const response = await githubFetch(token, repoPath);
  if (!response.ok) return { error: await errorMessage(response) };

  const repo = await response.json().catch(() => null);
  if (!repo?.default_branch) return { error: 'The repository has no default branch.' };
  return { branch: repo.default_branch };
}

/**
 * Creates the pull request for a committed run, or updates the existing PR for
 * the head branch. Failures are returned as prError so the run summary can still
 * be shown; a PR problem must not discard the agent's work.
 */
export async function ensurePullRequest({ token, repoPath, branch, meta, summary, runId }) {
  const result = { prNumber: null, prUrl: null, prError: null, prSkipped: false };

  if (meta?.prNumber && meta?.prUrl) {
    result.prNumber = meta.prNumber;
    result.prUrl = meta.prUrl;
    return result;
  }

  if (!branch) {
    result.prError = 'The workflow did not report a branch, so no pull request could be created.';
    return result;
  }

  if (meta?.committed === false) {
    result.prSkipped = true;
    return result;
  }

  const title =
    typeof meta?.title === 'string' && meta.title.trim()
      ? meta.title.trim()
      : 'Gemini CLI changes';
  const body = buildBody({ summary, runId, repoPath, meta });

  const found = await findPullRequests({ token, repoPath, branch });
  if (found.error) {
    result.prError = `Look up the pull request failed: ${found.error}`;
    return result;
  }

  const open = found.pulls.find((pull) => pull.state === 'open');
  const closedUnmerged = found.pulls.find(
    (pull) => pull.state !== 'open' && !pull.merged_at,
  );
  // Reopen a closed, unmerged PR so follow-up runs update the same review thread.
  const target = open || closedUnmerged || null;

  if (target) {
    if (target.state !== 'open') {
      const reopen = await githubFetch(token, `${repoPath}/pulls/${target.number}`, {
        method: 'PATCH',
        body: { state: 'open' },
      });
      if (!reopen.ok) {
        result.prNumber = target.number;
        result.prUrl = target.html_url;
        result.prError = `Reopen the pull request failed: ${await errorMessage(reopen)}`;
        return result;
      }
    }

    const patch = {};
    if (title && target.title !== title) patch.title = title;
    if (body && target.body !== body) patch.body = body;

    if (Object.keys(patch).length > 0) {
      const response = await githubFetch(token, `${repoPath}/pulls/${target.number}`, {
        method: 'PATCH',
        body: patch,
      });
      if (!response.ok) {
        result.prNumber = target.number;
        result.prUrl = target.html_url;
        result.prError = `Update the pull request failed: ${await errorMessage(response)}`;
        return result;
      }
    }

    result.prNumber = target.number;
    result.prUrl = target.html_url;
    return result;
  }

  let base = typeof meta?.baseBranch === 'string' ? meta.baseBranch.trim() : '';
  if (!base) {
    const defaults = await getDefaultBranch({ token, repoPath });
    if (defaults.error) {
      result.prError = `Look up the default branch failed: ${defaults.error}`;
      return result;
    }
    base = defaults.branch;
  }

  const response = await githubFetch(token, `${repoPath}/pulls`, {
    method: 'POST',
    body: { title, body, head: branch, base },
  });

  if (response.ok) {
    const pull = await response.json().catch(() => null);
    if (pull?.number && pull?.html_url) {
      result.prNumber = pull.number;
      result.prUrl = pull.html_url;
      return result;
    }
  }

  if (response.status === 422) {
    const retry = await findPullRequest({ token, repoPath, branch });
    if (!retry.error && retry.pull) {
      result.prNumber = retry.pull.number;
      result.prUrl = retry.pull.html_url;
      return result;
    }
  }

  result.prError = `Create the pull request failed: ${await errorMessage(response)}`;
  return result;
}