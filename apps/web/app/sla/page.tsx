'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Card, Empty, Kpi, PageHeader, SlaChip, StatusPill } from '@/components/ui';
import { api } from '@/lib/api';
import { peso } from '@/lib/money';
import { slaState, type Application } from '@/lib/types';

type Row = { app: Application; sla: NonNullable<ReturnType<typeof slaState>>; rank: number; referred: number };

export default function SlaWatch() {
  const router = useRouter();
  const [apps, setApps] = useState<Application[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<Application[]>('/applications').then(setApps).catch((e) => setError(e.message)); }, []);

  const rows = useMemo<Row[]>(() => (apps ?? []).flatMap((app) => {
    const sla = slaState(app.referredAt, app.status);
    if (!sla) return [];
    // Earliest referral = least time left, so sorting by referral time orders by remaining time.
    return [{ app, sla, rank: sla.breached ? 0 : sla.warn ? 1 : 2, referred: new Date(app.referredAt ?? 0).getTime() }];
  }).sort((a, b) => a.rank - b.rank || a.referred - b.referred), [apps]);

  const breached = rows.filter((r) => r.rank === 0).length;
  const warn = rows.filter((r) => r.rank === 1).length;

  return (
    <Shell>
      <PageHeader eyebrow="My work" title="SLA watch" description="Cases under the 24-hour review SLA, most urgent first." />
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {!apps && !error && <p className="muted">Loading…</p>}
      {apps && (
        <div className="grid gap-4">
          <div className="grid g4">
            <Kpi label="Breached" value={breached} />
            <Kpi label="Due within warn window" value={warn} note="Under 4 hours left" />
            <Kpi label="On track" value={rows.length - breached - warn} />
            <Kpi label="Total with an SLA" value={rows.length} />
          </div>
          <Card title="Cases with a review SLA" flush>
            {rows.length === 0 ? <Empty title="No cases under review SLA">Referred and escalated cases appear here.</Empty> : (
              <div className="tw">
                <table className="t">
                  <thead>
                    <tr><th scope="col">Reference</th><th scope="col">Applicant</th><th scope="col">Product</th><th scope="col" className="r">Amount</th><th scope="col">Status</th><th scope="col">SLA</th></tr>
                  </thead>
                  <tbody>
                    {rows.map(({ app: a, sla }) => (
                      <tr key={a.id} className="cl" onClick={() => router.push(`/applications/${a.id}`)}>
                        <td className="mono"><Link href={`/applications/${a.id}`} onClick={(e) => e.stopPropagation()}>{a.reference}</Link></td>
                        <td className="strong">{a.applicant.fullName}</td>
                        <td>{a.product?.name ?? '—'}</td>
                        <td className="r num">{peso(a.amountCentavos)}</td>
                        <td><StatusPill status={a.status} /></td>
                        <td><SlaChip sla={sla} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </Shell>
  );
}
