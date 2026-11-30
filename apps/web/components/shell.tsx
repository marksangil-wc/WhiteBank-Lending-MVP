'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BrandMark, Ico } from '@/components/icons';
import { demoSignIn, hasSuperAdmin, listDemoUsers, type DemoUser } from '@/lib/demo-auth';
import { activeLink, navGroupsFor } from '@/lib/nav';
import { getUser, ROLE_LABEL, signOut, type Role, type SessionUser } from '@/lib/session';

/** Roles that can open screens but change nothing. */
const READ_ONLY: Partial<Record<Role, string>> = {
  COMPLIANCE: 'Compliance can open every case but cannot change anything.',
};

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

/** Staff shell from the WhiteBank prototype: ink sidebar with grouped navigation, sticky top bar, content area. */
export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [menu, setMenu] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [users, setUsers] = useState<DemoUser[] | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => { const u = getUser(); if (!u) router.replace('/sign-in'); else setUser(u); }, [router]);
  useEffect(() => { setMenu(false); setRoleOpen(false); }, [path]);
  useEffect(() => {
    if (!roleOpen) return;
    if (!users) listDemoUsers().then(setUsers).catch((e) => setSwitchError((e as Error).message));
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setRoleOpen(false); };
    const onClick = (e: MouseEvent) => { if (popRef.current && !popRef.current.contains(e.target as Node)) setRoleOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, [roleOpen, users]);
  if (!user) return null;

  const groups = navGroupsFor(user.role);
  // Only the demo superadmin may switch users; everyone else signs out and logs in again.
  const canSwitch = hasSuperAdmin();
  const current = activeLink(groups.flatMap((g) => g.items), path);
  const readOnly = READ_ONLY[user.role];

  async function switchTo(email: string) {
    setSwitchError(null);
    try { setUser(await demoSignIn(email)); setRoleOpen(false); router.push('/queue'); } catch (e) { setSwitchError((e as Error).message); }
  }
  function logOut() { signOut(); router.push('/sign-in'); }

  return (
    <div className={`app ${menu ? 'open' : ''}`} onClick={(e) => { if (menu && e.target === e.currentTarget) setMenu(false); }}>
      <a className="skip" href="#main">Skip to content</a>
      <aside className="side" aria-label="Main navigation">
        <div className="brand"><BrandMark /><div><b>Lending Ops</b><small>WhiteBank Lending</small></div></div>
        <nav className="nav">
          {groups.map((g) => (
            <div className="ng" key={g.group}>
              <p>{g.group}</p>
              {g.items.map((n) => {
                const on = current?.href === n.href;
                return (
                  <Link key={n.href + n.label} href={n.href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}><Ico name={n.icon} /><span className="nl">{n.label}</span></span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="sideuser">
          <span className="avd" aria-hidden>{initials(user.name)}</span>
          <div><b>{user.name}</b><small>{ROLE_LABEL[user.role]}</small></div>
          <button className="lo" onClick={logOut} aria-label="Sign out" title="Sign out"><Ico name="out" /></button>
        </div>
        <div className="sidefoot">Demo · synthetic data · providers simulated</div>
      </aside>
      <div className="mainwrap">
        <header className="top">
          <button className="menu" onClick={() => setMenu(!menu)} aria-label="Toggle navigation" aria-expanded={menu}><Ico name="menu" /></button>
          <nav className="bc" aria-label="Breadcrumb">
            {current ? <><span>{current.group}</span><span className="sep">/</span><b>{current.label}</b></> : <b>Case</b>}
          </nav>
          <div className="topr">
            <span className="envsim" title="Bureau, KYC/AML, core banking and disbursement are simulated">DEMO · SIMULATED</span>
            <div style={{ position: 'relative' }} ref={popRef}>
              {canSwitch ? (
                <button className="role" onClick={() => setRoleOpen(!roleOpen)} aria-label={`Switch demo user (signed in as ${user.name}, ${ROLE_LABEL[user.role]})`} aria-haspopup="menu" aria-expanded={roleOpen}>
                  <span className="avd" aria-hidden>{initials(user.name)}</span><span className="rt">{ROLE_LABEL[user.role]}</span><Ico name="chev" />
                </button>
              ) : (
                <span className="role" aria-label={`Signed in as ${user.name}, ${ROLE_LABEL[user.role]}`} style={{ cursor: 'default' }}>
                  <span className="avd" aria-hidden>{initials(user.name)}</span><span className="rt">{ROLE_LABEL[user.role]}</span>
                </span>
              )}
              {canSwitch && roleOpen && (
                <div className="pop" role="menu" style={{ right: 0, top: 'calc(100% + 8px)', maxHeight: '70vh', overflow: 'auto' }}>
                  <h4>View the demo as</h4>
                  {switchError && <p className="err" role="alert" style={{ padding: '0 8px', color: 'var(--red-700)', fontSize: 12 }}>{switchError}</p>}
                  {!users && !switchError && <p className="muted" style={{ padding: '4px 8px', fontSize: 12.5 }}>Loading users…</p>}
                  {users?.map((u) => (
                    <button key={u.id} role="menuitem" className={`ri ${u.email === user.email ? 'on' : ''}`} onClick={() => switchTo(u.email)}>
                      <span className="av" aria-hidden>{initials(u.name)}</span>
                      <span><b>{ROLE_LABEL[u.role] ?? u.role}</b><small>{u.name} · {u.email}</small></span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="content" id="main">
          {readOnly && <div className="banner"><Ico name="info" /><div><b>Read-only access</b><span>{readOnly}</span></div></div>}
          {children}
        </main>
      </div>
    </div>
  );
}
