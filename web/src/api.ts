export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly issues: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}

const SESSION_LOST = 'enterpage:session-lost';

/** Reports a 401 from the admin API, except for the login and the session check, which expect it. */
export function noteStatus(url: string, status: number) {
  if (status === 401 && url.startsWith('/api/admin/') && url !== '/api/admin/login' && url !== '/api/admin/me') {
    window.dispatchEvent(new Event(SESSION_LOST));
  }
}

export function onSessionLost(fn: () => void): () => void {
  window.addEventListener(SESSION_LOST, fn);
  return () => window.removeEventListener(SESSION_LOST, fn);
}

async function request<T>(method: string, url: string, body?: unknown, contentType?: string): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  let payload: BodyInit | undefined;
  if (body instanceof Blob) {
    payload = body;
    headers['Content-Type'] = contentType ?? body.type;
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin' });
  noteStatus(url, res.status);
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const issues = Array.isArray(data.issues) ? data.issues : [];
    const detail = issues.length ? `: ${issues.map((i: { path: string; message: string }) => `${i.path} ${i.message}`).join(', ')}` : '';
    throw new ApiError(res.status, `${data.error ?? `Fehler ${res.status}`}${detail}`, issues);
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T>(url: string, body: unknown, contentType?: string) => request<T>('PUT', url, body, contentType),
  del: <T>(url: string) => request<T>('DELETE', url),
};
