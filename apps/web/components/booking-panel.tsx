'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { peso } from '@/lib/money';
import { clearIdempotencyKey, idempotencyKey, type SessionUser } from '@/lib/session';
import type { Application, Checklist, Disbursement, LoanAccount, Reconciliation, ScheduleLine } from '@/lib/types';
import { Alert, Button, Card, ConfirmDialog } from './ui';

type Action = 'prepare' | 'confirm' | 'disburse';

export function BookingPanel({ app: a, user, onChange, preparedById }: { app: Application; user: SessionUser; onChange: () => void; preparedById: string | null }) {
  const [account, setAccount] = useState<{ loanAccount: LoanAccount; schedule: ScheduleLine[]; disbursement?: Disbursement | null } | null>(null);
  const [recon, setRecon] = useState<Reconciliation | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<Checklist | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'warn' | 'ok'; text: string } | null>(null);
  const ops = user.role === 'LOAN_OPERATIONS';
  const booked = a.status === 'BOOKED' || a.status === 'DISBURSED';

  const loadBooked = useCallback(async () => {
    if (a.status === 'OFFER_ACCEPTED') {
      try { setChecklist(await api<Checklist>(`/applications/${a.id}/booking/checklist`)); setLoadError(null); }
      catch (e) { setLoadError(`Could not load the pre-booking checklist: ${(e as Error).message}`); }
      return;
    }
    setChecklist(null);
    if (!booked) return;
    try {
      const [acc, rec] = await Promise.all([
        api<{ loanAccount: LoanAccount; schedule: ScheduleLine[]; disbursement: Disbursement | null }>(`/applications/${a.id}/loan-account`),
        api<Reconciliation>(`/applications/${a.id}/reconciliation`),
      ]);
      setAccount(acc); setRecon(rec); setLoadError(null);
    } catch (e) {
      setLoadError(`Could not load the loan account: ${(e as Error).message}`);
    }
  }, [a.id, a.status, booked]);
  useEffect(() => { loadBooked(); }, [loadBooked, a.status]);

  async function run() {
    if (!pending) return;
    const action = pending; setBusy(true); setMsg(null);
    try {
      if (action === 'prepare') await api(`/applications/${a.id}/booking/prepare`, { method: 'POST' });
      else {
        const path = action === 'confirm' ? 'booking/confirm' : 'disburse';
        const r = await api<{ replayed: boolean }>(`/applications/${a.id}/${path}`, { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey(a.id, action) } });
        clearIdempotencyKey(a.id, action);
        if (r.replayed) setMsg({ tone: 'ok', text: 'This request had already gone through; showing the original result. Nothing was duplicated.' });
      }
      setPending(null); onChange();
    } catch (e) {
      setPending(null);
      const err = e as ApiError;
      const retryText = action === 'confirm'
        ? 'Core banking did not confirm the booking. Nothing will be duplicated: press “Confirm and book loan” again to retry safely.'
        : 'The payment service did not confirm. It will not pay out twice: press “Disburse funds” again to retry safely.';
      setMsg({ tone: err.status === 503 ? 'warn' : 'error', text: err.status === 503 ? retryText : err.message });
      onChange();
    } finally { setBusy(false); }
  }

  const showOpsActions = ops && ['OFFER_ACCEPTED', 'BOOKING_PENDING', 'BOOKED'].includes(a.status);
  if (!showOpsActions && !booked) return null;

  const confirmCopy: Record<Action, { title: string; body: string; label: string }> = {
    prepare: { title: 'Prepare booking?', body: 'This fixes the signed offer terms and repayment start date. A different operations user must confirm.', label: 'Prepare' },
    confirm: { title: 'Book this loan in core banking?', body: 'This creates the loan account and repayment schedule in core banking (simulated). It is safe to retry if it fails.', label: 'Book loan' },
    disburse: { title: 'Disburse funds?', body: 'This sends the principal to the borrower’s account (simulated payment). It pays out once, even if retried.', label: 'Disburse' },
  };

  return (
    <Card title="Booking and disbursement" aside={<span className="rounded bg-amber-100 px-1.5 text-xs font-bold text-amber-900">Core and payments SIMULATED</span>}>
      <div className="grid gap-3">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        {loadError && <Alert>{loadError} <button className="ml-1 font-bold underline" onClick={() => loadBooked()}>Try again</button></Alert>}
        {checklist && (
          <div>
            <h3 className="mb-1 text-xs font-bold uppercase tracking-wider">Pre-booking checklist {checklist.allOk ? <span className="text-emerald-700">· all passed</span> : <span className="text-red-700">· not ready</span>}</h3>
            <ul className="space-y-0.5 text-sm">{checklist.items.map((c) => <li key={c.item}><span className={c.ok ? 'text-emerald-700' : 'text-red-700'}>{c.ok ? '✓' : '✗'}</span> {c.item} <span className="text-xs text-slate-500">({c.detail})</span></li>)}</ul>
          </div>
        )}
        {showOpsActions && (
          <div className="flex flex-wrap items-center gap-2">
            {a.status === 'OFFER_ACCEPTED' && <Button variant="primary" disabled={!checklist?.allOk} onClick={() => setPending('prepare')}>Prepare booking</Button>}
            {a.status === 'BOOKING_PENDING' && <><Button variant="primary" disabled={preparedById === user.id} onClick={() => setPending('confirm')}>Confirm and book loan</Button><span className="text-xs">{preparedById === user.id ? 'You prepared this booking, so a different operations user must confirm it.' : 'Must be a different operations user from the one who prepared it.'}</span></>}
            {a.status === 'BOOKED' && <Button variant="primary" onClick={() => setPending('disburse')}>Disburse funds</Button>}
          </div>
        )}
        {account && (
          <>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm sm:grid-cols-4">
              <dt>Account</dt><dd className="font-mono text-ink-800">{account.loanAccount.accountNumber}</dd>
              <dt>Principal</dt><dd className="text-ink-800">{peso(account.loanAccount.principalCentavos)}</dd>
              <dt>Total interest</dt><dd className="text-ink-800">{peso(account.loanAccount.totalInterestCentavos)}</dd>
              <dt>Total repayable</dt><dd className="text-ink-800">{peso(BigInt(account.loanAccount.principalCentavos) + BigInt(account.loanAccount.totalInterestCentavos))}</dd>
              {account.disbursement && <><dt>Disbursed</dt><dd className="text-ink-800">{peso(account.disbursement.amountCentavos)} · <span className="font-mono text-xs">{account.disbursement.reference}</span></dd></>}
            </dl>
            <div className="max-h-72 overflow-auto rounded border">
              <table className="w-full text-xs tabular-nums">
                <thead className="sticky top-0 bg-slate-50 text-left"><tr><th className="px-2 py-1">#</th><th className="px-2 py-1">Due</th><th className="px-2 py-1 text-right">Principal</th><th className="px-2 py-1 text-right">Interest</th><th className="px-2 py-1 text-right">Instalment</th></tr></thead>
                <tbody>{account.schedule.map((l) => <tr key={l.seq} className="border-t"><td className="px-2 py-1">{l.seq}</td><td className="px-2 py-1">{l.dueDate}</td><td className="px-2 py-1 text-right">{peso(l.principalCentavos)}</td><td className="px-2 py-1 text-right">{peso(l.interestCentavos)}</td><td className="px-2 py-1 text-right">{peso(l.totalCentavos)}</td></tr>)}</tbody>
              </table>
            </div>
          </>
        )}
        {recon && (
          <div>
            <h3 className="mb-1 text-xs font-bold uppercase tracking-wider">Records agree? {recon.allOk ? <span className="text-emerald-700">Yes</span> : <span className="text-red-700">No</span>}</h3>
            <ul className="space-y-0.5 text-sm">{recon.checks.map((c) => <li key={c.check}><span className={c.ok ? 'text-emerald-700' : 'text-red-700'}>{c.ok ? '✓' : '✗'}</span> {c.check} <span className="text-xs text-slate-500">({c.detail})</span></li>)}</ul>
          </div>
        )}
      </div>
      <ConfirmDialog open={!!pending} title={pending ? confirmCopy[pending].title : ''} body={pending ? confirmCopy[pending].body : ''} confirmLabel={pending ? confirmCopy[pending].label : ''} onConfirm={run} onCancel={() => setPending(null)} busy={busy} />
    </Card>
  );
}
