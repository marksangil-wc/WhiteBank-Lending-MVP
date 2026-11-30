'use client';
import type { ReactNode } from 'react';
import { BrandMark } from './icons';

/** Centered card with the Lending Ops brand bar, shared by login and sign-up. */
export function AuthCard({ eyebrow, title, description, children }: { eyebrow: string; title: string; description?: string; children: ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', placeItems: 'center', padding: '32px 16px' }}>
      <main className="card" style={{ width: 'min(460px, 100%)' }}>
        <div style={{ background: 'var(--ink-900)', color: '#fff', borderRadius: '14px 14px 0 0', padding: '20px 22px' }} className="brand">
          <BrandMark /><div><b>Lending Ops</b><small>WhiteBank Lending</small></div>
        </div>
        <div className="bd">
          <div className="ph" style={{ marginBottom: 12 }}>
            <div><p className="eb">{eyebrow}</p><h1>{title}</h1>{description && <p className="d">{description}</p>}</div>
          </div>
          {children}
          <p className="muted" style={{ marginTop: 16, fontSize: 12 }}>Demo environment · synthetic data · external services simulated</p>
        </div>
      </main>
    </div>
  );
}
