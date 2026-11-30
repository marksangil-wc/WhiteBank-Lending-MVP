import { api } from './api';
import type { SessionUser } from './session';

export interface DemoUser { id: string; email: string; name: string; role: SessionUser['role'] }

export const listDemoUsers = () => api<DemoUser[]>('/auth/demo-users');

/** Demo sign-in: stores the token and user, as the sign-in page and the role switcher both need. */
export async function demoSignIn(email: string): Promise<SessionUser> {
  const r = await api<{ token: string; user: SessionUser }>('/auth/demo-sign-in', { method: 'POST', body: JSON.stringify({ email }) });
  localStorage.setItem('wb_token', r.token);
  localStorage.setItem('wb_user', JSON.stringify(r.user));
  return r.user;
}
