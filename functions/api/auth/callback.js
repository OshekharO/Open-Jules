import { completeOAuth } from '../_lib/auth.js';

function redirect(context, path, setCookie) {
  const origin = new URL(
    context.env.PUBLIC_SITE_URL || context.request.url,
  ).origin;
  const headers = { 'cache-control': 'no-store' };
  if (setCookie) headers['set-cookie'] = setCookie;
  return new Response(null, { status: 302, headers: { ...headers, location: `${origin}${path}` } });
}

export const onRequestGet = async (context) => {
  const url = new URL(context.request.url);
  try {
    const result = await completeOAuth(
      context,
      url.searchParams.get('code'),
      url.searchParams.get('state'),
    );
    if (result.ok === false) {
      return redirect(context, '/?auth_error=signin_failed');
    }
    return redirect(context, result.returnTo, result.setCookie);
  } catch {
    return redirect(context, '/?auth_error=signin_failed');
  }
};