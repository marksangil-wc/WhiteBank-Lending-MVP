'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { peso } from '@/lib/money';
import type { SessionUser } from '@/lib/session';
import type { Escalation, InformationRequest } from '@/lib/types';
import { Alert, Button, Card, inputCls, Required } from './ui';

/** PRD F2: requested documents and the simulated statement analysis. */
export function InfoCard({ requests, declaredIncome }: { requests: InformationRequest[]; declaredIncome: string }) {
  return (
    <Card title="Information requests" aside={<span className="rounded bg-amber-100 px-1.5 text-xs font-bold text-amber-900">Statement analysis SIMULATED</span>}>
      <ul className="space-y-3 text-sm">
        {requests.map((r) => (
          <li key={r.id}>
            <b className="text-ink-800">{r.item}</b> · requested by {r.requestedBy.name} {new Date(r.requestedAt).toLocaleString()} ·{' '}
            {r.status === 'OPEN' ? <span className="font-bold text-amber-700">waiting for borrower</span> : <span className="font-bold text-emerald-700">received {r.receivedAt && new Date(r.receivedAt).toLocaleString()}</span>}
            {r.analysis && (
              <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 sm:grid-cols-4">
                <dt>Avg monthly credits</dt><dd className="text-ink-800">{peso(r.analysis.averageMonthlyCreditsCentavos)}</dd>
                <dt>Verified income</dt><dd className="text-ink-800">{peso(r.analysis.verifiedMonthlyIncomeCentavos)}/mo</dd>
                <dt>Declared income</dt><dd className="text-ink-800">{peso(declaredIncome)}/mo</dd>
                <dt>Matches declared</dt><dd className={r.analysis.matchesDeclared ? 'font-bold text-emerald-700' : 'font-bold text-red-700'}>{r.analysis.matchesDeclared ? 'Yes (within 10%)' : 'No'}</dd>
              </dl>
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
      <div className="grid gap-2 text-sm">
        <p>Sanctions screening matched <b className="font-mono">{e.watchlist.join(', ') || '—'}</b>. Escalated {new Date(e.createdAt).toLocaleString()}.</p>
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
    <form onSubmit={submit} className="grid gap-2" noValidate>
      <label htmlFor={`rv-${id}`} className="text-sm font-medium">Review note<Required /></label>
      <textarea id={`rv-${id}`} rows={2} maxLength={1000} className={inputCls} value={note} onChange={(x) => setNote(x.target.value)} required aria-required />
      {err && <Alert>{err}</Alert>}
      <div><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Record review'}</Button></div>
    </form>
  );
}
