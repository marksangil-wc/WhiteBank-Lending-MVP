import { api } from './api';
import type { SessionUser } from './session';

export interface DemoUser { id: string; email: string; name: string; role: SessionUser['role'] }

const SUPER_KEY = 'wb_super';
const superToken = () => { try { return localStorage.getItem(SUPER_KEY); } catch { return null; } };
const asSuper = (): HeadersInit => { const t = superToken(); return t ? { Authorization: `Bearer ${t}` } : {}; };

function store(r: { token: string; user: SessionUser }) {
  localStorage.setItem('wb_token', r.token);
  localStorage.setItem('wb_user', JSON.stringify(r.user));
  return r.user;
}

/** Staff sign-in with email and password. */
export async function signIn(email: string, password: string): Promise<SessionUser> {
  return store(await api<{ token: string; user: SessionUser }>('/auth/sign-in', { method: 'POST', body: JSON.stringify({ email, password }) }));
}

/** Demo-only staff sign-up with a chosen role. */
export async function signUp(body: { name: string; email: string; password: string; role: SessionUser['role'] }): Promise<SessionUser> {
  return store(await api<{ token: string; user: SessionUser }>('/auth/sign-up', { method: 'POST', body: JSON.stringify(body) }));
}

/** Demo-only superadmin: opens the role picker. */
export async function superAdminSignIn(username: string, password: string) {
  const r = await api<{ token: string }>('/auth/superadmin/sign-in', { method: 'POST', body: JSON.stringify({ username, password }) });
  localStorage.setItem(SUPER_KEY, r.token);
}
export const hasSuperAdmin = () => !!superToken();

/** Role picker list (needs the superadmin session). */
export const listDemoUsers = () => api<DemoUser[]>('/auth/demo-users', { headers: asSuper() });

/** Acts as a seeded user (needs the superadmin session). */
export async function demoSignIn(email: string): Promise<SessionUser> {
  return store(await api<{ token: string; user: SessionUser }>('/auth/demo-sign-in', { method: 'POST', body: JSON.stringify({ email }), headers: asSuper() }));
}
