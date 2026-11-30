'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { getUser, ROLE_LABEL, signOut, type SessionUser } from '@/lib/session';

export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [menu, setMenu] = useState(false);

  useEffect(() => { const u = getUser(); if (!u) router.replace('/sign-in'); else setUser(u); }, [router]);
  if (!user) return null;

  const nav = [
    { href: '/queue', label: 'Work queue' },
    ...(user.role === 'LOAN_OFFICER' || user.role === 'BRANCH_OFFICER' ? [{ href: '/applications/new', label: user.role === 'BRANCH_OFFICER' ? 'Assisted application' : 'New application' }] : []),
    ...(user.role === 'CREDIT_RISK' ? [{ href: '/rulesets', label: 'Rules and kill switch' }] : []),
    ...(user.role === 'COMPLIANCE' ? [{ href: '/compliance', label: 'AML escalations' }] : []),
    { href: '/simulation', label: 'Simulated services' },
  ];

  return (
    <div className="md:grid md:min-h-screen md:grid-cols-[232px_minmax(0,1fr)]">
      <aside className={`${menu ? 'block' : 'hidden'} bg-ink-900 text-white md:block`}>
        <div className="px-5 py-4">
          <b className="block text-base font-extrabold">WhiteBank Lending</b>
          <small className="text-xs text-white/50">Staff workspace</small>
        </div>
        <nav className="px-3 pb-4">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setMenu(false)}
              className={`block rounded-lg px-3 py-2 text-sm font-semibold ${path === n.href ? 'bg-amber-500/20 text-white' : 'text-white/75 hover:bg-white/5'}`}>
              {n.label}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur md:px-6">
          <button className="rounded border px-2 py-1 text-sm md:hidden" onClick={() => setMenu(!menu)} aria-label="Toggle navigation">☰</button>
          <div className="ml-auto text-right leading-tight">
            <b className="block text-sm text-ink-800">{user.name}</b>
            <small className="text-xs">{ROLE_LABEL[user.role]}</small>
          </div>
          <button className="rounded-lg border px-2.5 py-1 text-xs font-bold" onClick={() => { signOut(); router.push('/sign-in'); }}>Switch user</button>
        </header>
        <main className="px-4 py-5 md:px-6">{children}</main>
      </div>
    </div>
  );
}
