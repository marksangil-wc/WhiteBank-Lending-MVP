'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AuthCard } from '@/components/auth-card';
import { Alert, Button, inputCls, Required } from '@/components/ui';
import { signIn, superAdminSignIn } from '@/lib/demo-auth';

/** Staff login (email + password), with a demo superadmin login that opens the role picker. */
export default function SignIn() {
  const router = useRouter();
  const [mode, setMode] = useState<'staff' | 'superadmin'>('staff');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === 'staff' && (!email.trim() || !password)) return setError('Enter your email and password.');
    if (mode === 'superadmin' && (!username.trim() || !password)) return setError('Enter the superadmin username and password.');
    setBusy(true);
    try {
      if (mode === 'staff') { await signIn(email.trim(), password); router.push('/queue'); }
      else { await superAdminSignIn(username.trim(), password); router.push('/sign-in/roles'); }
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  function switchMode(next: 'staff' | 'superadmin') { setMode(next); setPassword(''); setError(null); }

  return (
    <AuthCard eyebrow={mode === 'staff' ? 'Staff login' : 'Superadmin · demo'} title={mode === 'staff' ? 'Welcome back' : 'Log in as superadmin'}
      description={mode === 'staff' ? 'Log in with your WhiteBank staff account.' : 'The superadmin skips individual logins and picks any seeded staff user.'}>
      <form onSubmit={submit} noValidate>
        {error && <div style={{ marginBottom: 12 }}><Alert>{error}</Alert></div>}
        {mode === 'staff' ? (
          <div className="f"><label htmlFor="login-email">Email<Required /></label>
            <input id="login-email" type="email" autoComplete="username" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} required aria-required /></div>
        ) : (
          <div className="f"><label htmlFor="login-username">Username<Required /></label>
            <input id="login-username" autoComplete="username" className={inputCls} value={username} onChange={(e) => setUsername(e.target.value)} required aria-required /></div>
        )}
        <div className="f"><label htmlFor="login-password">Password<Required /></label>
          <input id="login-password" type="password" autoComplete="current-password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} required aria-required /></div>
        <Button type="submit" variant="primary" disabled={busy} style={{ width: '100%', justifyContent: 'center' }}>{busy ? 'Logging in…' : 'Log in'}</Button>
      </form>
      <div style={{ display: 'grid', gap: 8, marginTop: 14 }}>
        {mode === 'staff'
          ? <Button type="button" onClick={() => switchMode('superadmin')} style={{ width: '100%', justifyContent: 'center' }}>Log in as superadmin</Button>
          : <Button type="button" onClick={() => switchMode('staff')} style={{ width: '100%', justifyContent: 'center' }}>Back to staff login</Button>}
        {mode === 'staff' && <p className="muted" style={{ margin: 0, fontSize: 13, textAlign: 'center' }}>New here? <Link href="/sign-up">Create an account</Link></p>}
      </div>
    </AuthCard>
  );
}
