'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { peso } from '@/lib/money';
import { clearIdempotencyKey, idempotencyKey, type SessionUser } from '@/lib/session';
import type { Application, Checklist, Disbursement, LoanAccount, Reconciliation, ScheduleLine } from '@/lib/types';
import { Alert, Button, Card, ConfirmDialog, Pill } from './ui';
import { CheckRow, Kv, SimTag } from './case-extras';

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
    <Card title="Booking and disbursement" aside={<SimTag>Core and payments SIMULATED</SimTag>}>
      <div className="grid gap-3">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        {loadError && <Alert>{loadError} <button type="button" className="btn sm ml-1" onClick={() => loadBooked()}>Try again</button></Alert>}
        {checklist && (
          <div>
            <h4 className="sec-t" style={{ marginTop: 0 }}>Pre-booking checklist {checklist.allOk ? <Pill tone="ok">all passed</Pill> : <Pill tone="bad">not ready</Pill>}</h4>
            <div>{checklist.items.map((c) => <CheckRow key={c.item} ok={c.ok} label={c.item} detail={c.detail} />)}</div>
          </div>
        )}
        {showOpsActions && (
          <div className="flex flex-wrap items-center gap-2">
            {a.status === 'OFFER_ACCEPTED' && <Button variant="primary" disabled={!checklist?.allOk} onClick={() => setPending('prepare')}>Prepare booking</Button>}
            {a.status === 'BOOKING_PENDING' && <><Button variant="primary" disabled={preparedById === user.id} onClick={() => setPending('confirm')}>Confirm and book loan</Button><span className="muted text-xs">{preparedById === user.id ? 'You prepared this booking, so a different operations user must confirm it.' : 'Must be a different operations user from the one who prepared it.'}</span></>}
            {a.status === 'BOOKED' && <Button variant="primary" onClick={() => setPending('disburse')}>Disburse funds</Button>}
          </div>
        )}
        {account && (
          <>
            <Kv rows={[
              ['Account', <span key="a" className="mono">{account.loanAccount.accountNumber}</span>],
              ['Principal', peso(account.loanAccount.principalCentavos)],
              ['Total interest', peso(account.loanAccount.totalInterestCentavos)],
              ['Total repayable', peso(BigInt(account.loanAccount.principalCentavos) + BigInt(account.loanAccount.totalInterestCentavos))],
              account.disbursement && ['Disbursed', <>{peso(account.disbursement.amountCentavos)} · <span className="mono">{account.disbursement.reference}</span></>],
            ]} />
            <div className="tw max-h-72 overflow-y-auto" tabIndex={0} role="region" aria-label="Repayment schedule">
              <table className="t tabular-nums">
                <caption className="sr-only">Repayment schedule</caption>
                <thead><tr><th scope="col">#</th><th scope="col">Due</th><th scope="col" className="r">Principal</th><th scope="col" className="r">Interest</th><th scope="col" className="r">Instalment</th></tr></thead>
                <tbody>{account.schedule.map((l) => <tr key={l.seq}><td>{l.seq}</td><td>{l.dueDate}</td><td className="r">{peso(l.principalCentavos)}</td><td className="r">{peso(l.interestCentavos)}</td><td className="r">{peso(l.totalCentavos)}</td></tr>)}</tbody>
              </table>
            </div>
          </>
        )}
        {recon && (
          <div>
            <h4 className="sec-t" style={{ marginTop: 0 }}>Records agree? {recon.allOk ? <Pill tone="ok">Yes</Pill> : <Pill tone="bad">No</Pill>}</h4>
            <div>{recon.checks.map((c) => <CheckRow key={c.check} ok={c.ok} label={c.check} detail={c.detail} />)}</div>
          </div>
        )}
      </div>
      <ConfirmDialog open={!!pending} title={pending ? confirmCopy[pending].title : ''} body={pending ? confirmCopy[pending].body : ''} confirmLabel={pending ? confirmCopy[pending].label : ''} onConfirm={run} onCancel={() => setPending(null)} busy={busy} />
    </Card>
  );
}
