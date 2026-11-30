'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Card, Empty, PageHeader, Pill, SlaChip, StatusPill } from '@/components/ui';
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
  const mine = useMemo(() => (apps ?? []).filter((a) => role && MY_ACTION[role].includes(a.status)), [apps, role]);
  const rows = tab === 'all' ? (apps ?? []) : mine;
  const router = useRouter();

  return (
    <Shell>
      <PageHeader eyebrow="Work queue" title="Cases"
        actions={(role === 'LOAN_OFFICER' || role === 'BRANCH_OFFICER') && <Link href="/applications/new" className="btn pri">New application</Link>} />
      <div className="tabs" role="tablist" aria-label="Queue filter">
        {(['mine', 'all'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={tab === t ? 'on' : ''}>
            {t === 'mine' ? 'Needs my action' : 'All I can see'}
            {apps && <span className="cnt">{t === 'mine' ? mine.length : apps.length}</span>}
          </button>
        ))}
      </div>
      {error && <Alert>{error}</Alert>}
      {!apps && !error && <p className="muted">Loading…</p>}
      {apps && rows.length === 0 && <Card title="Cases" flush><Empty title="Nothing here right now." /></Card>}
      {rows.length > 0 && (
        <Card title={tab === 'mine' ? 'Needs my action' : 'All I can see'} flush>
          <div className="tw">
            <table className="t">
              <thead>
                <tr><th scope="col">Reference</th><th scope="col">Applicant</th><th scope="col" className="r">Amount</th><th scope="col">Tenor</th><th scope="col">Status</th><th scope="col">Review SLA</th><th scope="col">Updated</th></tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id} className="cl" onClick={() => router.push(`/applications/${a.id}`)}>
                    <td className="mono"><Link href={`/applications/${a.id}`} onClick={(e) => e.stopPropagation()}>{a.reference}</Link></td>
                    <td className="strong">{a.applicant.fullName}{a.channel === 'MOBILE' && <> <Pill tone="info">Customer app</Pill></>}</td>
                    <td className="r num">{peso(a.amountCentavos)}</td>
                    <td>{a.tenorMonths} mo</td>
                    <td><StatusPill status={a.status} /></td>
                    <td><SlaChip sla={slaState(a.referredAt, a.status)} /></td>
                    <td className="muted" style={{ fontSize: 12 }}>{new Date(a.updatedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </Shell>
  );
}
