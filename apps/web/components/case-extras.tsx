'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { peso } from '@/lib/money';
import type { SessionUser } from '@/lib/session';
import type { Escalation, InformationRequest } from '@/lib/types';
import { Alert, Button, Card, inputCls, Pill, Required } from './ui';

/** Prototype key-value list (dl.kv): one .fld per term so the grid wraps cleanly at any width. */
export function Kv({ rows }: { rows: Array<[ReactNode, ReactNode] | false | null | undefined> }) {
  return (
    <dl className="kv">
      {rows.map((r, i) => r && <div className="fld" key={i}><dt>{r[0]}</dt><dd>{r[1]}</dd></div>)}
    </dl>
  );
}

/** Marks an integration that is simulated in this MVP. */
export function SimTag({ children }: { children: ReactNode }) {
  return <Pill tone="info">{children}</Pill>;
}

/** Pass/fail line used for checklists and reconciliation (prototype .rr row). */
export function CheckRow({ ok, label, detail }: { ok: boolean; label: ReactNode; detail?: ReactNode }) {
  return (
    <div className="rr">
      <span className={`ic ${ok ? 'p' : 'f'}`} aria-hidden>{ok ? '✓' : '✗'}</span>
      <span><span className="sr-only">{ok ? 'Passed: ' : 'Failed: '}</span>{label}</span>
      {detail && <span className="v">{detail}</span>}
    </div>
  );
}

/** PRD F2: requested documents and the simulated statement analysis. */
export function InfoCard({ requests, declaredIncome }: { requests: InformationRequest[]; declaredIncome: string }) {
  return (
    <Card title="Information requests" aside={<SimTag>Statement analysis SIMULATED</SimTag>}>
      <ul className="hist">
        {requests.map((r) => (
          <li key={r.id}>
            <b>{r.item}</b>{' '}
            {r.status === 'OPEN' ? <Pill tone="warn">waiting for borrower</Pill> : <Pill tone="ok">received {r.receivedAt && new Date(r.receivedAt).toLocaleString()}</Pill>}
            <small>requested by {r.requestedBy.name} {new Date(r.requestedAt).toLocaleString()}</small>
            {r.analysis && (
              <div className="mt-2">
                <Kv rows={[
                  ['Avg monthly credits', peso(r.analysis.averageMonthlyCreditsCentavos)],
                  ['Verified income', `${peso(r.analysis.verifiedMonthlyIncomeCentavos)}/mo`],
                  ['Declared income', `${peso(declaredIncome)}/mo`],
                  ['Matches declared', <Pill key="m" tone={r.analysis.matchesDeclared ? 'ok' : 'bad'}>{r.analysis.matchesDeclared ? 'Yes (within 10%)' : 'No'}</Pill>],
                ]} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** PRD F6: the AML escalation on a case. Compliance can record its review; everyone else sees its status. */
export function EscalationCard({ escalation: e, user, onChange }: { escalation: Escalation; user: SessionUser; onChange: () => void }) {
  return (
    <Card title="Compliance escalation (AML)">
      <div className="grid gap-3">
        <div className="trig bad" style={{ marginBottom: 0 }}>
          <div>Sanctions screening matched <b className="mono">{e.watchlist.join(', ') || '—'}</b>. Escalated {new Date(e.createdAt).toLocaleString()}.</div>
        </div>
        {e.status === 'REVIEWED'
          ? <Alert tone="ok">Reviewed by {e.reviewedBy?.name} {e.reviewedAt && new Date(e.reviewedAt).toLocaleString()}: “{e.reviewNote}”</Alert>
          : user.role === 'COMPLIANCE' ? <ReviewForm id={e.id} onDone={onChange} /> : <Alert tone="warn">Open — waiting for Compliance review.</Alert>}
      </div>
    </Card>
  );
}

export function ReviewForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [note, setNote] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (!note.trim()) return setErr('Add a review note');
    setBusy(true); setErr(null);
    try { await api(`/compliance/escalations/${id}/review`, { method: 'POST', body: JSON.stringify({ note }) }); onDone(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} noValidate>
      <div className="f">
        <label htmlFor={`rv-${id}`}>Review note<Required /></label>
        <textarea id={`rv-${id}`} rows={2} maxLength={1000} className={inputCls} value={note} onChange={(x) => setNote(x.target.value)} required aria-required aria-invalid={!!err} />
      </div>
      {err && <div className="mb-3"><Alert>{err}</Alert></div>}
      <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Record review'}</Button>
    </form>
  );
}

export interface IdentityCheck {
  id: string; provider: 'TENCENT_EKYC' | 'SIMULATED_EKYC'; status: 'PENDING' | 'PASSED' | 'FAILED'; message: string | null;
  similarity: number | null; documentPassed: boolean | null; attempts: number; createdAt: string; completedAt: string | null;
}

/** Customer-app eKYC (Tencent Cloud, or simulated) for the borrower behind this case. Hidden when there is none. */
export function IdentityCard({ applicationId }: { applicationId: string }) {
  const [checks, setChecks] = useState<IdentityCheck[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<IdentityCheck[]>(`/applications/${applicationId}/identity-checks`).then(setChecks).catch((e) => setError((e as Error).message));
  }, [applicationId]);
  if (error) return <Card title="Identity verification"><Alert>{error}</Alert></Card>;
  if (!checks?.length) return null;
  const latest = checks[0];
  const tone = latest.status === 'PASSED' ? 'ok' : latest.status === 'FAILED' ? 'bad' : 'warn';
  return (
    <Card title="Identity verification" aside={latest.provider === 'TENCENT_EKYC' ? <Pill tone="info">Tencent Cloud eKYC</Pill> : <SimTag>SIMULATED eKYC</SimTag>}>
      <p style={{ margin: '0 0 10px' }}><Pill tone={tone}>{{ PASSED: 'Verified', FAILED: 'Not verified', PENDING: 'In progress' }[latest.status]}</Pill></p>
      <Kv rows={[
        ['Result', latest.message ?? '—'],
        latest.similarity !== null && ['Face match', `${latest.similarity.toFixed(1)}%`],
        latest.documentPassed !== null && ['ID document', latest.documentPassed ? 'Passed' : 'Failed'],
        ['Attempts', String(latest.attempts)],
        ['Completed', latest.completedAt ? new Date(latest.completedAt).toLocaleString() : 'not yet'],
        checks.length > 1 && ['Earlier checks', checks.slice(1).map((c) => c.status.toLowerCase()).join(', ')],
      ]} />
    </Card>
  );
}
