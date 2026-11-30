'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AuthCard } from '@/components/auth-card';
import { Alert, Button, inputCls, Required } from '@/components/ui';
import { signUp } from '@/lib/demo-auth';
import { ROLE_LABEL, type Role } from '@/lib/session';

const ROLES = Object.keys(ROLE_LABEL) as Role[];

/** Demo-only staff sign-up. A real deployment provisions staff through the bank's SSO instead. */
export default function SignUp() {
  const router = useRouter();
  const [f, setF] = useState({ name: '', email: '', password: '', role: '' as Role | '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const missing = [!f.name.trim() && 'full name', !f.email.trim() && 'email', !f.password && 'password', !f.role && 'role'].filter(Boolean);
    if (missing.length) return setError(`Enter your ${missing.join(', ')}.`);
    if (f.password.length < 6) return setError('Password must be at least 6 characters.');
    setBusy(true);
    try { await signUp({ name: f.name.trim(), email: f.email.trim(), password: f.password, role: f.role as Role }); router.push('/queue'); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  return (
    <AuthCard eyebrow="Demo sign-up" title="Create a staff account" description="Demo only: pick the role to try. New approvers have no approval authority until one is configured.">
      <form onSubmit={submit} noValidate>
        {error && <div style={{ marginBottom: 12 }}><Alert>{error}</Alert></div>}
        <div className="f"><label htmlFor="su-name">Full name<Required /></label>
          <input id="su-name" autoComplete="name" className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required aria-required /></div>
        <div className="f"><label htmlFor="su-email">Email<Required /></label>
          <input id="su-email" type="email" autoComplete="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required aria-required /></div>
        <div className="f"><label htmlFor="su-password">Password<Required /></label>
          <input id="su-password" type="password" autoComplete="new-password" minLength={6} className={inputCls} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required aria-required aria-describedby="su-password-h" />
          <p id="su-password-h" className="h">At least 6 characters.</p></div>
        <div className="f"><label htmlFor="su-role">Role<Required /></label>
          <select id="su-role" className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })} required aria-required>
            <option value="">Choose a role…</option>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select></div>
        <Button type="submit" variant="primary" disabled={busy} style={{ width: '100%', justifyContent: 'center' }}>{busy ? 'Creating…' : 'Create account'}</Button>
      </form>
      <p className="muted" style={{ marginTop: 14, fontSize: 13, textAlign: 'center' }}>Already have an account? <Link href="/sign-in">Log in</Link></p>
    </AuthCard>
  );
}
