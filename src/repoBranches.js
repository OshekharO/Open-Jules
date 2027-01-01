const STORAGE_KEY = 'jules-web.repo-branches.v1';
const MAX_ENTRIES = 100;

const INVALID_BRANCH_CHARS = /[\s~^:?*[\]\\]/;

function isValidBranch(branch) {
  if (typeof branch !== 'string' || !branch) return false;
  if (branch !== branch.trim()) return false;
  if (branch.length > 255) return false;
  if (branch.startsWith('-') || branch.endsWith('.lock')) return false;
  if (branch.startsWith('/') || branch.endsWith('/')) return false;
  if (INVALID_BRANCH_CHARS.test(branch)) return false;
  if (branch.includes('..') || branch.includes('//') || branch.includes('@{')) return false;
  return branch !== '@';
}

function readStore() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const entries = {};
    for (const [repo, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object') continue;
      if (typeof entry.branch !== 'string' || !isValidBranch(entry.branch)) continue;
      entries[repo] = {
        branch: entry.branch,
        updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '',
      };
    }
    return entries;
  } catch {
    return {};
  }
}

function writeStore(entries) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns the last branch this browser used for a repository, if it is still
 * valid. Branches are keyed by full repository name and never leave the device.
 */
export function getBranchForRepo(repoFullName) {
  if (typeof repoFullName !== 'string' || !repoFullName) return null;
  const entry = readStore()[repoFullName];
  if (!entry) return null;
  return { repo: repoFullName, branch: entry.branch, updatedAt: entry.updatedAt };
}

/** Remembers the branch used by the last successful commit for a repository. */
export function rememberBranch(repoFullName, branch) {
  if (typeof repoFullName !== 'string' || !repoFullName) return false;
  if (!isValidBranch(branch)) return false;

  const entries = readStore();
  entries[repoFullName] = { branch, updatedAt: new Date().toISOString() };

  const ranked = Object.entries(entries).sort(
    (left, right) => Date.parse(right[1].updatedAt || 0) - Date.parse(left[1].updatedAt || 0),
  );
  const trimmed = Object.fromEntries(
    ranked.slice(0, MAX_ENTRIES).map(([repo, entry]) => [repo, entry]),
  );
  return writeStore(trimmed);
}