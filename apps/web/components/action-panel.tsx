'use client';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { peso, pesosToCentavos } from '@/lib/money';
import type { SessionUser } from '@/lib/session';
import { OVERRIDE_REASONS, type CaseDetail } from '@/lib/types';
import { Alert, Button, Card, ConfirmDialog, inputCls, Required } from './ui';

type Pending = { title: string; body: React.ReactNode; label: string; run: () => Promise<unknown> } | null;

export function ActionPanel({ detail, user, onChange }: { detail: CaseDetail; user: SessionUser; onChange: () => void }) {
  const { application: a, decisions, recommendations } = detail;
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ msg: string; code?: string } | null>(null);

  async function run() {
    if (!pending) return;
    setBusy(true); setError(null);
    try { await pending.run(); setPending(null); onChange(); }
    catch (e) { setPending(null); setError({ msg: (e as Error).message, code: e instanceof ApiError ? e.code : undefined }); onChange(); }
    finally { setBusy(false); }
  }
  const post = (path: string, body?: object) => api(`/applications/${a.id}/${path}`, { method: 'POST', body: body ? JSON.stringify(body) : undefined });

  let content: React.ReactNode = null;
  if ((user.role === 'LOAN_OFFICER' || user.role === 'BRANCH_OFFICER') && a.status === 'DRAFT') {
    const scanned = detail.documents.length > 0;
    const needsIncome = scanned && !a.verifiedIncomeCentavos;
    const needsConsent = !a.consentGivenAt;
    content = <div className="grid gap-3">
      {needsConsent && <div className="trig" style={{ marginBottom: 0, display: 'block' }}>
        <p className="mb-2">This draft came from email or file intake, so the borrower has not consented to the credit, sanctions and data-processing checks yet.</p>
        <Button onClick={() => setPending({ title: 'Record borrower consent?', body: 'Confirm the borrower agreed to the credit bureau, sanctions screening and data-processing checks. This is recorded in the case history.', label: 'Record consent', run: () => post('consent') })}>Record borrower consent</Button>
      </div>}
      {/* keyed on the scan so the income field starts from the OCR figure once a payslip exists */}
      <PayslipStep key={detail.documents.at(-1)?.id ?? 'no-scan'} detail={detail} onScan={() => post('documents/payslip').then(() => { setError(null); onChange(); }).catch((e) => setError({ msg: (e as Error).message }))}
        onConfirm={(c) => setPending({ title: `Confirm verified income ${peso(c)}/month?`, body: 'The decision uses this figure for debt-to-income and refers the case if it differs from declared income by more than the policy allows.', label: 'Confirm', run: () => post('verified-income', { monthlyIncomeCentavos: c }) })} />
      <div><Button variant="primary" disabled={needsIncome || needsConsent} aria-describedby={[needsConsent && 'submit-hint-consent', needsIncome && 'submit-hint-income'].filter(Boolean).join(' ') || undefined} onClick={() => setPending({ title: 'Submit for decision?', body: 'The bureau and sanctions checks run and the decision engine decides. The application cannot be edited afterwards.', label: 'Submit', run: () => post('submit') })}>Submit for decision</Button>
      {needsConsent && <p className="muted mt-1 text-xs" id="submit-hint-consent">Record the borrower’s consent first.</p>}
      {needsIncome && <p className="muted mt-1 text-xs" id="submit-hint-income">Confirm the verified income first.</p>}</div>
    </div>;
  } else if (user.role === 'LOAN_OFFICER' && a.status === 'INFO_REQUESTED') {
    content = <Button variant="primary" onClick={() => setPending({ title: 'Record statements received?', body: 'Records the borrower’s upload (simulated) and runs the simulated bank-statement analysis. The case returns to review.', label: 'Record and analyse', run: () => post('information/receive') })}>Record statements received</Button>;
  } else if (user.role === 'LOAN_OFFICER' && (a.status === 'REFERRED' || a.status === 'AUTO_DECLINED')) {
    const hard = decisions[0]?.reasonCodes.some((r) => r.code === 'SANCTIONS_MATCH' || r.code === 'AGE_OUT_OF_RANGE');
    content = hard ? <Alert tone="info">Hard policy decline: this case is read-only for lending staff.{decisions[0]?.reasonCodes.some((r) => r.code === 'SANCTIONS_MATCH') && ' It has been escalated to Compliance.'}</Alert> : <>
      {a.status === 'REFERRED' && <div className="pb-3" style={{ borderBottom: '1px solid var(--border-s)' }}><Button onClick={() => setPending({ title: 'Request 3 months of bank statements?', body: 'The case waits for the borrower’s documents. The request is recorded in the case history.', label: 'Request', run: () => post('information/request', { months: 3 }) })}>Request bank statements</Button></div>}
      <RecommendForm autoDeclined={a.status === 'AUTO_DECLINED'} productLimits={a.product} onSubmit={(body, summary) => setPending({ title: 'Send recommendation?', body: summary, label: 'Send to approver', run: () => post('recommend', body) })} /></>;
  } else if (user.role === 'APPROVER' && (a.status === 'RECOMMENDED' || a.status === 'ESCALATED')) {
    const rec = recommendations[0];
    const amount = rec?.action === 'COUNTER_OFFER' ? rec.counterAmountCentavos! : a.amountCentavos;
    const tenor = rec?.action === 'COUNTER_OFFER' ? rec.counterTenorMonths! : a.tenorMonths;
    // Same rule as the server: no limit means no approval authority.
    const over = user.authorityLimitCentavos === null || BigInt(amount) > BigInt(user.authorityLimitCentavos);
    content = a.status === 'ESCALATED' && over
      ? <Alert tone="info">Escalated above your authority of {peso(user.authorityLimitCentavos)}. An approver whose limit covers {peso(amount)} must decide it.</Alert>
      : <DecideForm amount={amount} tenor={tenor} limit={user.authorityLimitCentavos} overLimit={over} canEscalate={a.status === 'RECOMMENDED'} recDecline={rec?.action === 'DECLINE'}
      onDecide={(body) => setPending({
        title: body.decision === 'APPROVE' ? `Approve ${peso(amount)}?` : 'Decline this application?',
        body: body.decision === 'APPROVE' ? <>You approve <b>{peso(amount)}</b> over <b>{tenor} months</b>. This is recorded under your name.</> : 'The application is declined and the case closes.',
        label: body.decision === 'APPROVE' ? 'Approve' : 'Decline', run: () => post('decide', body),
      })}
      onEscalate={(note) => setPending({ title: 'Escalate to a higher approver?', body: `${peso(amount)} is above your authority. A higher approver must decide.`, label: 'Escalate', run: () => post('escalate', { note }) })} />;
  }

  // Withdrawal (PRD WF-012): a draft, a referral, or a case waiting for documents the borrower never sends.
  const canWithdraw = (user.role === 'LOAN_OFFICER' && ['DRAFT', 'REFERRED', 'INFO_REQUESTED'].includes(a.status)) || (user.role === 'BRANCH_OFFICER' && a.status === 'DRAFT');
  if (canWithdraw && !decisions[0]?.reasonCodes.some((r) => r.code === 'SANCTIONS_MATCH')) {
    content = <>{content}<div className="pt-3" style={{ borderTop: '1px solid var(--border-s)' }}><Button variant="danger" onClick={() => setPending({ title: 'Withdraw this application?', body: 'The case closes as withdrawn and cannot be reopened. The reason is recorded in the case history.', label: 'Withdraw', run: () => post('withdraw', { reason: 'Withdrawn by staff on the borrower’s request' }) })}>Withdraw application</Button></div></>;
  }
  if (!content && !error) return null;
  return (
    <Card title="Your action">
      <div className="grid gap-3">
        {error && <Alert>{error.code === 'AUTHORITY_EXCEEDED' ? <><b>Above your authority.</b> {error.msg}</> : error.msg}</Alert>}
        {content}
      </div>
      <ConfirmDialog open={!!pending} title={pending?.title ?? ''} body={pending?.body} confirmLabel={pending?.label ?? ''} onConfirm={run} onCancel={() => setPending(null)} busy={busy} />
    </Card>
  );
}

function RecommendForm({ autoDeclined, productLimits: p, onSubmit }: {
  autoDeclined: boolean; productLimits: CaseDetail['application']['product'];
  onSubmit: (body: object, summary: React.ReactNode) => void;
}) {
  const [action, setAction] = useState<'APPROVE' | 'DECLINE' | 'COUNTER_OFFER'>('APPROVE');
  const [amount, setAmount] = useState(''); const [tenor, setTenor] = useState('');
  const [reason, setReason] = useState(''); const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const needsReason = autoDeclined && action !== 'DECLINE';

  function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    const body: Record<string, unknown> = { action, note: note || undefined };
    if (action === 'COUNTER_OFFER') {
      const c = pesosToCentavos(amount); const t = Number(tenor);
      if (!c || !Number.isInteger(t) || t <= 0) return setErr('Enter a counter-offer amount and whole months');
      body.counterAmountCentavos = c; body.counterTenorMonths = t;
    }
    if (needsReason && !reason) return setErr('Choose an override reason: this goes against the automated decline');
    if (reason === 'OTHER' && !note.trim()) return setErr('Add a note for reason "Other"');
    if (reason) body.overrideReasonCode = reason;
    onSubmit(body, <>Recommend <b>{action.replace('_', ' ').toLowerCase()}</b>{action === 'COUNTER_OFFER' && <> of <b>{peso(body.counterAmountCentavos as string)}</b> over <b>{tenor} months</b></>}{reason && <> with override reason <b>{reason}</b></>}. An approver decides next.</>);
  }

  return (
    <form onSubmit={submit} noValidate>
      <fieldset className="mb-3" aria-required>
        <legend className="strong text-sm">Recommendation<Required /></legend>
        <div className="flex flex-wrap gap-3 text-sm">
          {(['APPROVE', 'COUNTER_OFFER', 'DECLINE'] as const).map((x) => (
            <label key={x} className="flex items-center gap-1"><input type="radio" name="action" checked={action === x} onChange={() => setAction(x)} required /> {x === 'COUNTER_OFFER' ? 'Counter-offer' : x[0] + x.slice(1).toLowerCase()}</label>
          ))}
        </div>
      </fieldset>
      {action === 'COUNTER_OFFER' && (
        <div className="grid grid-cols-2 gap-2">
          <div className="f"><label htmlFor="c-amt">Amount (₱)<Required /></label><input id="c-amt" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" required aria-required placeholder="120,000" /></div>
          <div className="f"><label htmlFor="c-ten">Months<Required /></label><input id="c-ten" className={inputCls} value={tenor} onChange={(e) => setTenor(e.target.value)} inputMode="numeric" required aria-required placeholder="36" /></div>
          <p className="muted col-span-2 -mt-2 mb-3 text-xs">Product limits {peso(p.minAmountCentavos)} – {peso(p.maxAmountCentavos)}, {p.minTenorMonths}–{p.maxTenorMonths} months.</p>
        </div>
      )}
      <div className="f">
        <label htmlFor="o-reason">Override reason{needsReason && <Required />}</label>
        <select id="o-reason" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} required={needsReason} aria-required={needsReason}>
          <option value="">{needsReason ? 'Required: choose a reason…' : 'Not an override'}</option>
          {Object.entries(OVERRIDE_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="f">
        <label htmlFor="r-note">Note{reason === 'OTHER' && <Required />}</label>
        <textarea id="r-note" className={inputCls} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} required={reason === 'OTHER'} aria-required={reason === 'OTHER'} />
      </div>
      {err && <div className="mb-3"><Alert>{err}</Alert></div>}
      <Button type="submit" variant="primary">Review and send</Button>
    </form>
  );
}

function DecideForm({ amount, tenor, limit, overLimit, canEscalate, recDecline, onDecide, onEscalate }: {
  amount: string; tenor: number; limit: string | null; overLimit: boolean; canEscalate: boolean; recDecline: boolean;
  onDecide: (b: { decision: 'APPROVE' | 'DECLINE'; overrideReasonCode?: string; note?: string }) => void; onEscalate: (note?: string) => void;
}) {
  const [reason, setReason] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState<string | null>(null);
  return (
    <div className="grid gap-3 text-sm">
      <p>Approving <b className="strong">{peso(amount)}</b> over <b className="strong">{tenor} months</b>. Your authority: <b className="strong">{limit === null ? 'none' : peso(limit)}</b>.</p>
      {overLimit && <Alert tone="warn">This is above your authority. You can decline or escalate it; the server blocks an approval.</Alert>}
      {recDecline && (
        <div className="f" style={{ marginBottom: 0 }}>
          <label htmlFor="a-reason">Override reason (to approve against a decline recommendation)<Required /></label>
          <select id="a-reason" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} required aria-required>
            <option value="">Choose a reason…</option>
            {Object.entries(OVERRIDE_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      )}
      <div className="f" style={{ marginBottom: 0 }}><label htmlFor="a-note">Note{reason === 'OTHER' && <Required />}</label><textarea id="a-note" rows={2} maxLength={1000} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} required={reason === 'OTHER'} aria-required={reason === 'OTHER'} /></div>
      {err && <Alert>{err}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => {
          if (recDecline && !reason) return setErr('Choose an override reason to approve against the recommendation');
          if (reason === 'OTHER' && !note.trim()) return setErr('Add a note for reason "Other"');
          setErr(null); onDecide({ decision: 'APPROVE', overrideReasonCode: reason || undefined, note: note || undefined });
        }}>Approve</Button>
        <Button variant="danger" onClick={() => onDecide({ decision: 'DECLINE', note: note || undefined })}>Decline</Button>
        {canEscalate && overLimit && <Button onClick={() => onEscalate(note || undefined)}>Escalate</Button>}
      </div>
    </div>
  );
}

/** PRD F3: scan the payslip (simulated OCR), see any income mismatch, confirm the verified figure. */
function PayslipStep({ detail, onScan, onConfirm }: { detail: CaseDetail; onScan: () => void; onConfirm: (centavos: string) => void }) {
  const a = detail.application;
  const doc = detail.documents.at(-1);
  const [income, setIncome] = useState(doc ? centavosToPesoInput(doc.extraction.monthlyIncomeCentavos) : '');
  const [err, setErr] = useState<string | null>(null);
  if (!doc) return <div className="text-sm"><p className="muted mb-2">Optional for branch-assisted applications: scan the borrower’s payslip.</p><Button onClick={onScan}>Scan payslip (simulated OCR)</Button></div>;
  return (
    <div className="grid gap-2 text-sm">
      <p>Payslip read by OCR: <b className="strong">{peso(doc.extraction.monthlyIncomeCentavos)}/mo</b> ({doc.extraction.confidence}% confidence) · declared <b className="strong">{peso(a.applicant.monthlyIncomeCentavos)}/mo</b></p>
      {doc.mismatch && <Alert tone="warn">Income mismatch: the payslip differs from declared income. Confirm the verified figure; the case will be referred for review.</Alert>}
      {a.verifiedIncomeCentavos
        ? <Alert tone="ok">Verified income confirmed: {peso(a.verifiedIncomeCentavos)}/mo</Alert>
        : <form className="flex flex-wrap items-end gap-2" noValidate onSubmit={(e) => { e.preventDefault(); const c = pesosToCentavos(income); if (!c) return setErr('Enter the verified monthly income in pesos'); setErr(null); onConfirm(c); }}>
            <div className="f" style={{ marginBottom: 0 }}><label htmlFor="vi">Verified monthly income (₱)<Required /></label><input id="vi" className={inputCls} value={income} onChange={(e) => setIncome(e.target.value)} inputMode="decimal" required aria-required aria-invalid={!!err} aria-describedby={err ? 'vi-err' : undefined} /></div>
            <Button type="submit">Confirm income</Button>
            {err && <p id="vi-err" className="f w-full" style={{ marginBottom: 0 }}><span className="err" role="alert">{err}</span></p>}
          </form>}
    </div>
  );
}

/** Exact peso text for an input, keeping centavos (4567850 → "45678.50"). */
function centavosToPesoInput(c: string): string {
  const v = BigInt(c);
  const frac = v % 100n;
  return frac === 0n ? (v / 100n).toString() : `${v / 100n}.${frac.toString().padStart(2, '0')}`;
}
