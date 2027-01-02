import { getJson, postJson } from './api.js';

export async function fetchAccount() {
  try {
    const data = await getJson('/api/auth/me');
    if (data && data.ok && data.user) return data.user;
  } catch {
    // 401 means "not signed in"; network failures also leave the manual path available.
  }
  return null;
}

export async function fetchProfile(tokenValue) {
  try {
    const data = await postJson('/api/profile', tokenValue ? { userToken: tokenValue } : {});
    if (data && data.ok && data.profile) return data.profile;
  } catch {
    // Profile details are optional; the sidebar still shows the signed-in login.
  }
  return null;
}
export function redirectToLogin(returnTo = `${window.location.pathname}${window.location.search}`) {
  const url = new URL('/api/auth/login', window.location.origin);
  url.searchParams.set('return_to', returnTo);
  window.location.assign(url.toString());
}

export async function signOut() {
  try {
    await postJson('/api/auth/logout', {});
  } catch {
    // The local account state is cleared regardless; a failed revocation still
    // leaves the browser cookie unusable for new requests after a reload.
  }
}