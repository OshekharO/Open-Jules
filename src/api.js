const NETWORK_ERROR =
  'Could not reach the Jules Web API. Check that the Pages Functions are running.';
const REQUEST_TIMEOUT_MS = 30_000;
const SERVER_ERROR_MESSAGES = {
  500: 'The server returned a 500 error. Wait a moment and try again.',
  502: 'The server returned a 502 Bad gateway. The request may not have been processed. Wait a minute and try again, and check GitHub before retrying.',
  503: 'The server is temporarily unavailable (503). Wait a moment and try again.',
  504: 'The server did not respond in time (504). Wait a moment and try again.',
};

function httpErrorMessage(response) {
  const status = response.status;
  if (SERVER_ERROR_MESSAGES[status]) return SERVER_ERROR_MESSAGES[status];
  if (status >= 500) return `The server returned ${status}. Wait a moment and try again.`;
  if (status === 401) return 'The request was rejected (401). Check your GitHub token and try again.';
  if (status === 403) return 'The request was forbidden (403). Check the token permissions and try again.';
  if (status === 404) return 'The request was not found (404). Check the repository and try again.';
  return `Request failed with status ${status}.`;
}

async function requestJson(method, path, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(path, {
      method,
      headers: payload ? { 'content-type': 'application/json' } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (error) {
    if (error && error.name === 'AbortError') {
      const timeout = new Error(
        'The API took longer than 30 seconds to respond. Try again.',
      );
      timeout.timeout = true;
      throw timeout;
    }
    throw new Error(NETWORK_ERROR);
  } finally {
    clearTimeout(timer);
  }

  let text = '';
  try {
    text = await response.text();
  } catch {
    text = '';
  }

  let data = null;
  let parseFailed = false;
  try {
    data = JSON.parse(text);
  } catch {
    parseFailed = true;
  }

  const jsonBody =
    data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  if (!response.ok || parseFailed || jsonBody.ok === false) {
    const error = new Error((jsonBody && jsonBody.error) || httpErrorMessage(response));
    error.status = response.status;
    error.data = {
      ...jsonBody,
      status: response.status,
      ...(parseFailed
        ? {
            body: text.slice(0, 2000),
            contentType: response.headers.get('content-type') || '',
            cfRay: response.headers.get('cf-ray') || '',
          }
        : {}),
    };
    throw error;
  }

  return data;
}

export async function postJson(path, payload) {
  return requestJson('POST', path, payload);
}

export async function getJson(path) {
  return requestJson('GET', path, undefined);
}

export function errorDetails(error) {
  const data = error && error.data;
  const status = data && typeof data.status === 'number'
    ? data.status
    : error && error.status;
  return {
    message: (data && data.error) || (error && error.message) || 'Request failed.',
    status: typeof status === 'number' ? status : null,
    step: data && typeof data.step === 'string' ? data.step : '',
    githubStatus: data && data.githubStatus ? data.githubStatus : null,
    githubMessage: data && data.githubMessage ? data.githubMessage : '',
    githubBody: data && data.githubBody ? data.githubBody : '',
    hint: data && typeof data.hint === 'string' ? data.hint : '',
    body: data && typeof data.body === 'string' ? data.body : '',
    contentType: data && typeof data.contentType === 'string' ? data.contentType : '',
    cfRay: data && typeof data.cfRay === 'string' ? data.cfRay : '',
  };
}