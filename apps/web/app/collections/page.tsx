'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Button, Card, Empty, Kpi, PageHeader, Pill } from '@/components/ui';
import { api } from '@/lib/api';
import { CASE_STATUS_LABEL, type CollectionCase } from '@/lib/collections';
import { peso } from '@/lib/money';
import { getUser } from '@/lib/session';
import { BUCKET_TONE, CASE_TONE } from './tones';

export default function CollectionsQueue() {
  const router = useRouter();
  const [cases, setCases] = useState<CollectionCase[] | null>(null);
  const [tab, setTab] = useState<'OPEN' | 'ALL'>('OPEN');
  const [msg, setMsg] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Read the role after mount: the server render has no user, so reading it during render would mismatch hydration.
  const [role, setRole] = useState<string | undefined>(undefined);
  useEffect(() => { setRole(getUser()?.role); }, []);
  const canRun = role === 'COLLECTOR' || role === 'LOAN_OPERATIONS';

  const load = useCallback(() => {
    api<CollectionCase[]>(`/collections/cases${tab === 'OPEN' ? '?status=OPEN' : ''}`).then(setCases).catch((e) => setMsg({ tone: 'error', text: e.message }));
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  async function run(path: 'run-delinquency' | 'run-reminders') {
    setBusy(true); setMsg(null);
    try {
      const r = await api<Record<string, string | number>>(`/collections/${path}`, { method: 'POST' });
      setMsg({ tone: 'ok', text: path === 'run-delinquency'
        ? `Delinquency run as of ${r.asOf}: ${r.loansChecked} loans checked, ${r.opened} opened, ${r.cured} cured, ${r.reopened} reopened.`
        : `Reminders for ${r.sentOn}: ${r.sent} sent, ${r.failed} failed, ${r.skipped} already sent.` });
      load();
    } catch (e) { setMsg({ tone: 'error', text: (e as Error).message }); } finally { setBusy(false); }
  }

  const overdue = cases?.reduce((a, c) => a + BigInt(c.overdueCentavos), 0n) ?? 0n;
  return (
    <Shell>
      <PageHeader eyebrow="Collections" title="Collector queue"
        actions={canRun && <>
          <Button onClick={() => run('run-delinquency')} disabled={busy}>Run delinquency job</Button>
          <Button onClick={() => run('run-reminders')} disabled={busy}>Send today&apos;s reminders</Button>
        </>} />
      {cases && (
        <div className="grid g4 mb-4 gap-3">
          <Kpi label="Cases shown" value={cases.length} />
          <Kpi label="Open" value={cases.filter((c) => c.status === 'OPEN').length} />
          <Kpi label="90+ days" value={cases.filter((c) => c.bucket === '90+').length} />
          <Kpi label="Overdue" value={peso(overdue)} />
        </div>
      )}
      <div className="tabs" role="tablist" aria-label="Case filter">
        {(['OPEN', 'ALL'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={tab === t ? 'on' : ''}>
            {t === 'OPEN' ? 'Open cases' : 'All cases'}
          </button>
        ))}
      </div>
      {msg && <div className="mb-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      {!cases && !msg && <p className="muted">Loading…</p>}
      {cases && (
        <Card title={tab === 'OPEN' ? 'Open cases' : 'All cases'} flush>
          {cases.length === 0 ? <Empty title="No collection cases.">Run the delinquency job to check booked loans.</Empty> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="t">
                <thead>
                  <tr><th>Borrower</th><th>Account</th><th>Bucket</th><th className="r">DPD</th><th className="r">Overdue</th><th className="r">Principal balance</th><th>Status</th><th>Next action</th></tr>
                </thead>
                <tbody>
                  {cases.map((c) => (
                    <tr key={c.id} className="cl" onClick={() => router.push(`/collections/${c.id}`)}>
                      <td className="strong"><Link href={`/collections/${c.id}`} onClick={(e) => e.stopPropagation()}>{c.borrowerName}</Link></td>
                      <td className="mono">{c.accountNumber}</td>
                      <td>{c.bucket ? <Pill tone={BUCKET_TONE[c.bucket]}>{c.bucket} days</Pill> : '—'}</td>
                      <td className="r strong mono">{c.dpd}</td>
                      <td className="r mono">{peso(c.overdueCentavos)}</td>
                      <td className="r mono">{peso(c.outstandingPrincipalCentavos)}</td>
                      <td><Pill tone={CASE_TONE[c.status]}>{CASE_STATUS_LABEL[c.status]}</Pill></td>
                      <td className="muted">{c.nextAction}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </Shell>
  );
}
