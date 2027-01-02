import { authFailure, resolveGithubToken } from './_lib/auth.js';
import {
  fail,
  githubFailure,
  githubFetch,
  handleRoute,
  json,
  readJson,
} from './_lib/http.js';

async function profileRequest(context) {
  const body = await readJson(context.request);
  const resolved = await resolveGithubToken(context, body || {});
  if (!resolved.token) return authFailure(resolved);
  const token = resolved.token;

  const userResponse = await githubFetch(token, '/user');
  if (!userResponse.ok) return githubFailure('read the GitHub profile', userResponse);
  const user = await userResponse.json();

  let stars = 0;
  const reposResponse = await githubFetch(token, '/user/repos?per_page=100&sort=stargazers');
  if (reposResponse.ok) {
    const repos = await reposResponse.json().catch(() => []);
    if (Array.isArray(repos)) {
      stars = repos.reduce((total, repo) => total + (repo?.stargazers_count || 0), 0);
    }
  }

  return json({
    ok: true,
    profile: {
      login: user.login,
      name: user.name || null,
      avatarUrl: user.avatar_url || null,
      followers: user.followers || 0,
      following: user.following || 0,
      publicRepos: user.public_repos || 0,
      stars,
    },
  });
}

export const onRequestPost = handleRoute(profileRequest);