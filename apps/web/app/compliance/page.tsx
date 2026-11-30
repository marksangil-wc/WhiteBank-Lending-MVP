'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ReviewForm } from '@/components/case-extras';
import { Shell } from '@/components/shell';
import { Alert } from '@/components/ui';
import { api } from '@/lib/api';
import type { Escalation } from '@/lib/types';

export default function Compliance() {
  const [rows, setRows] = useState<Escalation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api<Escalation[]>('/compliance/escalations').then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  return (
    <Shell>
      <p className="text-xs font-bold uppercase tracking-widest text-amber-700">Compliance</p>
      <h1 className="mb-1 text-2xl font-extrabold text-ink-800">AML escalations</h1>
      <p className="mb-4 max-w-2xl text-sm">Sanctions hits are declined automatically and escalated here. Reviewing records your finding; it never changes the loan decision.</p>
      {error && <Alert>{error}</Alert>}
      {rows && rows.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm">No escalations.</p>}
      <div className="grid max-w-3xl gap-3">
        {rows?.map((e) => (
          <section key={e.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><Link className="font-mono text-amber-700 hover:underline" href={`/applications/${e.applicationId}`}>{e.reference}</Link> · <b className="text-ink-800">{e.applicant}</b></div>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${e.status === 'OPEN' ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>{e.status === 'OPEN' ? 'Open' : 'Reviewed'}</span>
            </div>
            <p className="mt-1 text-sm">Matched <span className="font-mono">{e.watchlist.join(', ')}</span> · {e.reasonCodes.map((r) => r.code).join(', ')} · {new Date(e.createdAt).toLocaleString()}</p>
            <div className="mt-2">{e.status === 'OPEN' ? <ReviewForm id={e.id} onDone={load} /> : <p className="text-sm">“{e.reviewNote}” — {e.reviewedBy?.name}</p>}</div>
          </section>
        ))}
      </div>
    </Shell>
  );
}
