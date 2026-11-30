'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BrandMark } from '@/components/icons';
import { initials } from '@/components/shell';
import Link from 'next/link';
import { demoSignIn, hasSuperAdmin, listDemoUsers, type DemoUser } from '@/lib/demo-auth';
import { ROLE_LABEL } from '@/lib/session';

/** Role picker for the demo superadmin: act as any seeded user without their password. */
export default function RolePicker() {
  const router = useRouter();
  const [users, setUsers] = useState<DemoUser[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hasSuperAdmin()) { router.replace('/sign-in'); return; }
    listDemoUsers().then(setUsers).catch((e) => setError(e.message));
  }, [router]);

  async function signIn(email: string) {
    try {
      await demoSignIn(email);
      router.push('/queue');
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', placeItems: 'center', padding: '32px 16px' }}>
      <main className="card" style={{ width: 'min(520px, 100%)' }}>
        <div style={{ background: 'var(--ink-900)', color: '#fff', borderRadius: '14px 14px 0 0', padding: '20px 22px' }} className="brand">
          <BrandMark /><div><b>Lending Ops</b><small>WhiteBank Lending</small></div>
        </div>
        <div className="bd">
          <div className="ph" style={{ marginBottom: 12 }}>
            <div><p className="eb">Superadmin · demo</p><h1>Choose a staff user</h1><p className="d">Act as any seeded user. Synthetic data only; external services are simulated.</p></div>
          </div>
          {error && <div className="trig bad" role="alert">{error}</div>}
          {!users.length && !error && <p className="muted">Loading users…</p>}
          <ul style={{ display: 'grid', gap: 8, listStyle: 'none', margin: 0, padding: 0 }}>
            {users.map((u) => (
              <li key={u.id}>
                <button onClick={() => signIn(u.email)} className="role" style={{ width: '100%', padding: '9px 12px' }}>
                  <span className="av" aria-hidden>{initials(u.name)}</span>
                  <span><b>{u.name}</b><small>{ROLE_LABEL[u.role] ?? u.role} · {u.email}</small></span>
                </button>
              </li>
            ))}
          </ul>
          <p className="muted" style={{ marginTop: 14, fontSize: 13 }}><Link href="/sign-in">← Back to login</Link></p>
        </div>
      </main>
    </div>
  );
}
