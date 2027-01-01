import { handleRoute } from '../_lib/http.js';
import { startOAuth } from '../_lib/auth.js';

export const onRequestGet = handleRoute(async (context) => {
  const url = new URL(context.request.url);
  const returnTo = url.searchParams.get('return_to') || '/';
  const target = await startOAuth(context, returnTo);

  if (typeof target !== 'string') return target;

  return new Response(null, {
    status: 302,
    headers: {
      location: target,
      'cache-control': 'no-store',
    },
  });
});