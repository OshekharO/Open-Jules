import { destroySession, isSecureRequest, sessionCookie } from '../_lib/auth.js';
import { handleRoute, json } from '../_lib/http.js';

export const onRequestPost = handleRoute(async (context) => {
  await destroySession(context);
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'set-cookie': sessionCookie('', 0, isSecureRequest(context)),
    'cache-control': 'no-store',
  };
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
});