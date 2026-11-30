'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';

interface DemoUser { id: string; email: string; name: string; role: string }

export default function SignIn() {
  const router = useRouter();
  const [users, setUsers] = useState<DemoUser[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { api<DemoUser[]>('/auth/demo-users').then(setUsers).catch((e) => setError(e.message)); }, []);

  async function signIn(email: string) {
    try {
      const r = await api<{ token: string; user: DemoUser }>('/auth/demo-sign-in', { method: 'POST', body: JSON.stringify({ email }) });
      localStorage.setItem('wb_token', r.token);
      localStorage.setItem('wb_user', JSON.stringify(r.user));
      router.push('/queue');
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="mb-1 text-2xl font-extrabold text-ink-800">WhiteBank Lending</h1>
      <p className="mb-4 text-sm">Demo sign-in. Pick a seeded staff user.</p>
      {error && <p role="alert" className="mb-3 rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      <ul className="space-y-2">
        {users.map((u) => (
          <li key={u.id}>
            <button onClick={() => signIn(u.email)} className="w-full rounded-lg border bg-white p-3 text-left hover:bg-amber-50">
              <b className="block text-ink-800">{u.name}</b>
              <small>{u.role.replace('_', ' ')} · {u.email}</small>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
