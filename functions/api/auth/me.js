import { getSessionUser } from '../_lib/auth.js';
import { fail, handleRoute, json } from '../_lib/http.js';

export const onRequestGet = handleRoute(async (context) => {
  const session = await getSessionUser(context);
  if (!session.ok) {
    return fail('Not signed in.', 401, { authRequired: true });
  }
  return json({ ok: true, auth: 'session', user: session.user });
});