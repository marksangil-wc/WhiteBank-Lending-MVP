'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ReviewForm } from '@/components/case-extras';
import { Shell } from '@/components/shell';
import { Alert, Card, Empty, Kpi, PageHeader, Pill } from '@/components/ui';
import { api } from '@/lib/api';
import type { Escalation } from '@/lib/types';

export default function Compliance() {
  const [rows, setRows] = useState<Escalation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api<Escalation[]>('/compliance/escalations').then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const openCount = rows?.filter((e) => e.status === 'OPEN').length ?? 0;
  return (
    <Shell>
      <PageHeader eyebrow="Compliance" title="AML escalations"
        description="Sanctions hits are declined automatically and escalated here. Reviewing records your finding; it never changes the loan decision." />
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {rows && (
        <div className="grid g4 mb-4 gap-3">
          <Kpi label="Open" value={openCount} />
          <Kpi label="Reviewed" value={rows.length - openCount} />
          <Kpi label="Total" value={rows.length} />
        </div>
      )}
      {!rows && !error && <p className="muted">Loading…</p>}
      {rows && rows.length === 0 && <Card title="Escalations"><Empty title="No escalations." /></Card>}
      <div className="grid max-w-3xl gap-3">
        {rows?.map((e) => (
          <Card key={e.id}
            title={<><Link className="mono" href={`/applications/${e.applicationId}`}>{e.reference}</Link> · <span className="strong">{e.applicant}</span></>}
            aside={<Pill tone={e.status === 'OPEN' ? 'warn' : 'ok'}>{e.status === 'OPEN' ? 'Open' : 'Reviewed'}</Pill>}>
            <p className="muted">Matched <span className="mono">{e.watchlist.join(', ')}</span> · {e.reasonCodes.map((r) => r.code).join(', ')} · {new Date(e.createdAt).toLocaleString()}</p>
            <div className="mt-3">{e.status === 'OPEN' ? <ReviewForm id={e.id} onDone={load} /> : <p>“{e.reviewNote}” — {e.reviewedBy?.name}</p>}</div>
          </Card>
        ))}
      </div>
    </Shell>
  );
}
