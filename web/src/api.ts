export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly issues: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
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

export async function logout() {
  try {
    const res = await api.post<{ redirect: string }>('/auth/logout');
    window.location.href = res.redirect;
  } catch {
    window.location.href = '/login?loggedOut=1';
  }
}
