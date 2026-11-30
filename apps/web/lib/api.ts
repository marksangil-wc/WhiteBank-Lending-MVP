const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let token: string | null = null;
  try { token = typeof window !== 'undefined' ? window.localStorage.getItem('wb_token') : null; } catch { /* storage unavailable */ }
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth')) {
    window.location.href = '/sign-in';
  }
  if (!res.ok) {
    const message = res.status === 429
      ? 'Too many requests. Wait a minute and try again.'
      : Array.isArray(body.message) ? body.message.join('; ') : body.message ?? res.statusText;
    throw new ApiError(res.status, message, typeof body.error === 'string' ? body.error : undefined);
  }
  return body as T;
}
