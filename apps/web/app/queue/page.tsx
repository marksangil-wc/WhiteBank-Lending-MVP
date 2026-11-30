'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, SlaChip, StatusPill } from '@/components/ui';
import { api } from '@/lib/api';
import { peso } from '@/lib/money';
import { getUser, type Role } from '@/lib/session';
import { slaState, type Application, type Status } from '@/lib/types';

const MY_ACTION: Record<Role, Status[]> = {
  LOAN_OFFICER: ['DRAFT', 'REFERRED', 'INFO_REQUESTED', 'AUTO_APPROVED', 'APPROVED'],
  APPROVER: ['RECOMMENDED', 'ESCALATED'],
  LOAN_OPERATIONS: ['OFFER_ACCEPTED', 'BOOKING_PENDING', 'BOOKED'],
  COMPLIANCE: ['AUTO_DECLINED'],
  BRANCH_OFFICER: ['DRAFT'],
  CREDIT_RISK: [], // credit risk never acts on a case
  COLLECTOR: [], // filled in by the F7 track
};

export default function Queue() {
  const [apps, setApps] = useState<Application[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'mine' | 'all'>('mine');
  const role = typeof window !== 'undefined' ? getUser()?.role : undefined;

  useEffect(() => { api<Application[]>('/applications').then(setApps).catch((e) => setError(e.message)); }, []);
  const rows = useMemo(() => (apps ?? []).filter((a) => tab === 'all' || (role && MY_ACTION[role].includes(a.status))), [apps, tab, role]);

  return (
    <Shell>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-amber-700">Work queue</p>
          <h1 className="text-2xl font-extrabold text-ink-800">Cases</h1>
        </div>
        {(role === 'LOAN_OFFICER' || role === 'BRANCH_OFFICER') && <Link href="/applications/new" className="rounded-lg bg-ink-800 px-3 py-2 text-sm font-bold text-white">New application</Link>}
      </div>
      <div className="mb-3 flex gap-1 border-b border-slate-200">
        {(['mine', 'all'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-bold ${tab === t ? 'border-amber-500 text-ink-800' : 'border-transparent text-slate-500'}`}>
            {t === 'mine' ? 'Needs my action' : 'All I can see'}
          </button>
        ))}
      </div>
      {error && <Alert>{error}</Alert>}
      {!apps && !error && <p className="text-sm">Loading…</p>}
      {apps && rows.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm">Nothing here right now.</p>}
      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
              <tr><th className="px-3 py-2">Reference</th><th className="px-3 py-2">Applicant</th><th className="px-3 py-2 text-right">Amount</th><th className="px-3 py-2">Tenor</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Review SLA</th><th className="px-3 py-2">Updated</th></tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="border-t border-slate-100 hover:bg-amber-50">
                  <td className="px-3 py-2 font-mono"><Link className="text-amber-700 underline-offset-2 hover:underline" href={`/applications/${a.id}`}>{a.reference}</Link></td>
                  <td className="px-3 py-2 font-semibold text-ink-800">{a.applicant.fullName}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{peso(a.amountCentavos)}</td>
                  <td className="px-3 py-2">{a.tenorMonths} mo</td>
                  <td className="px-3 py-2"><StatusPill status={a.status} /></td>
                  <td className="px-3 py-2"><SlaChip sla={slaState(a.referredAt, a.status)} /></td>
                  <td className="px-3 py-2 text-xs">{new Date(a.updatedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}
