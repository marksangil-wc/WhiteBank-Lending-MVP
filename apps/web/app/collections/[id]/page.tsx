'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Button, Card, ConfirmDialog, Empty, inputCls, Kpi, Pill, Required, useConfirm } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { bps, CASE_STATUS_LABEL, type CaseDetail, type Proposal, type SLine } from '@/lib/collections';
import { peso, pesosToCentavos } from '@/lib/money';
import { clearIdempotencyKey, getUser, idempotencyKey, type SessionUser } from '@/lib/session';
import { BUCKET_TONE, CASE_TONE } from '../tones';

type Msg = { tone: 'error' | 'ok' | 'warn'; text: string } | null;
const errText = (e: unknown) => (e instanceof ApiError && e.code ? `${e.message} (${e.code})` : (e as Error).message);

export default function CollectionCasePage() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<CaseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const load = useCallback(() => {
    api<CaseDetail>(`/collections/cases/${id}`).then((x) => { setD(x); setError(null); }).catch((e) => setError(errText(e)));
  }, [id]);
  useEffect(() => { setUser(getUser()); load(); }, [load]);

  if (!d || !user) return <Shell>{error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>}</Shell>;
  const c = d.case;
  const open = c.status === 'OPEN';
  const role = user.role;

  return (
    <Shell>
      <nav className="crumb" aria-label="Breadcrumb"><Link href="/collections">Collector queue</Link> / <span className="mono">{c.accountNumber}</span></nav>
      <div className="casehd mb-4">
        <div>
          <p className="muted">Collection case · <span className="mono">{c.accountNumber}</span></p>
          <h1>{c.borrowerName}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone={CASE_TONE[c.status]}>{CASE_STATUS_LABEL[c.status]}</Pill>
          {c.bucket && <Pill tone={BUCKET_TONE[c.bucket]}>{c.bucket} days</Pill>}
          <Pill tone="dark">{d.totals?.dpd ?? c.dpd} DPD</Pill>
        </div>
      </div>
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {d.servicingError && <div className="mb-3"><Alert tone="warn">{d.servicingError} Figures below are from the last delinquency run ({c.asOf}).</Alert></div>}

      <div className="grid g4 mb-4 gap-3">
        <Kpi label="Overdue" value={peso(d.totals?.overdueCentavos ?? c.overdueCentavos)} />
        <Kpi label="Principal balance" value={peso(d.totals?.outstandingPrincipalCentavos ?? c.outstandingPrincipalCentavos)} />
        <Kpi label="Booked loan" value={`${peso(d.loan.principalCentavos)} · ${d.loan.tenorMonths} mo`} />
        <Kpi label="As of" value={d.servicing?.asOf ?? c.asOf} />
      </div>

      <div className="split">
        <div className="grid min-w-0 gap-4">
          <Card flush title="Repayment schedule (from the core)" aside={d.servicing && <span className="muted">Schedule generation {d.servicing.generation}</span>}>
            {d.servicing ? <Schedule lines={d.servicing.lines} /> : <Empty title="Unavailable while the servicing feed is down." />}
          </Card>
          <Card title="Actions log">
            {d.actions.length === 0 ? <p className="muted">No actions yet.</p> : (
              <ul className="hist">
                {d.actions.map((a) => (
                  <li key={a.id}>
                    <b>{a.type === 'PROMISE_TO_PAY' ? 'Promise to pay' : a.type === 'CALL' ? 'Call' : 'Note'}</b>
                    {a.outcome && <> · {a.outcome.replace(/_/g, ' ').toLowerCase()}</>}
                    {a.promiseAmountCentavos && <> · {peso(a.promiseAmountCentavos)} by {a.promiseDate}</>}
                    {a.note && <> · {a.note}</>}
                    <small>{a.actorName} · {new Date(a.occurredAt).toLocaleString()}</small>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Reminders sent" flush>
            {d.reminders.length === 0 ? <Empty title="None yet." /> : (
              <div style={{ overflowX: 'auto' }}>
              <table className="t">
                <thead><tr><th>Day</th><th>Channel</th><th>Template</th><th>Status</th><th>Reference</th></tr></thead>
                <tbody>{d.reminders.map((r) => (
                  <tr key={r.id}><td className="mono" style={{ whiteSpace: 'nowrap' }}>{r.sentOn}</td><td>{r.channel}</td><td>{r.template}</td>
                    <td><Pill tone={r.status === 'SENT' ? 'ok' : 'bad'}>{r.status}{r.attempts > 1 ? ` (${r.attempts} attempts)` : ''}</Pill></td><td className="mono">{r.reference ?? r.error}</td></tr>
                ))}</tbody>
              </table>
              </div>
            )}
          </Card>
          <RestructurePanel d={d} user={user} onChange={load} />
          <Card title="Case history">
            <ul className="hist">
              {d.activity.map((e) => <li key={e.id}><b>{e.action.replace(/^COLLECTION_/, '').replace(/_/g, ' ').toLowerCase()}</b> · {e.actorLabel}<small className="mono">{new Date(e.createdAt).toLocaleString()}</small></li>)}
            </ul>
          </Card>
        </div>
        <div className="grid content-start gap-4">
          {role === 'COLLECTOR' && open && <ActionForm d={d} onChange={load} />}
          <WriteOffPanel d={d} user={user} onChange={load} />
        </div>
      </div>
    </Shell>
  );
}

const LINE_TONE: Record<NonNullable<SLine['status']>, 'ok' | 'bad' | '' | 'dark'> = { PAID: 'ok', MISSED: 'bad', UPCOMING: '', CLOSED: 'dark' };

function Schedule({ lines }: { lines: SLine[] }) {
  return (
    <div style={{ maxHeight: 384, overflow: 'auto' }}>
      <table className="t">
        <thead style={{ position: 'sticky', top: 0 }}><tr><th>#</th><th>Due</th><th className="r">Principal</th><th className="r">Interest</th><th className="r">Instalment</th>{lines[0]?.status && <><th className="r">Paid</th><th>Status</th></>}</tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={`${i}-${l.seq}`} className="mono">
            <td>{l.seq}</td><td style={{ whiteSpace: 'nowrap' }}>{l.dueDate}</td><td className="r">{peso(l.principalCentavos)}</td><td className="r">{peso(l.interestCentavos)}</td><td className="r">{peso(l.totalCentavos)}</td>
            {l.status && <><td className="r">{peso(l.paidCentavos)}</td><td><Pill tone={LINE_TONE[l.status]}>{l.status.toLowerCase()}</Pill></td></>}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function ActionForm({ d, onChange }: { d: CaseDetail; onChange: () => void }) {
  const [type, setType] = useState<'CALL' | 'PROMISE_TO_PAY' | 'NOTE'>('CALL');
  const [outcome, setOutcome] = useState('REACHED');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault(); setMsg(null);
    const body: Record<string, string> = { type };
    if (type === 'CALL') body.outcome = outcome;
    if (type === 'PROMISE_TO_PAY') {
      const c = pesosToCentavos(amount);
      if (!c) { setMsg({ tone: 'error', text: 'Enter a peso amount greater than zero (up to 2 decimals).' }); return; }
      body.amountCentavos = c; body.promiseDate = date;
    }
    if (note.trim()) body.note = note.trim();
    setBusy(true);
    try {
      await api(`/collections/cases/${d.case.id}/actions`, { method: 'POST', body: JSON.stringify(body) });
      setMsg({ tone: 'ok', text: 'Saved.' }); setAmount(''); setDate(''); setNote(''); onChange();
    } catch (err) { setMsg({ tone: 'error', text: errText(err) }); } finally { setBusy(false); }
  }

  return (
    <Card title="Log an action">
      <p className="muted mb-3">Contact rules: calls {d.contact.hours}, at most {d.contact.maxCallsPerDay} per day. Calls today: <b className="strong">{d.contact.callsToday}</b>{!d.contact.withinHours && <> · <Pill tone="bad">outside contact hours now</Pill></>}</p>
      <form onSubmit={submit}>
        <div className="f"><label htmlFor="case-f1">Type<Required /></label>
            <select id="case-f1" className={inputCls} value={type} onChange={(e) => setType(e.target.value as typeof type)} required aria-required>
            <option value="CALL">Call</option><option value="PROMISE_TO_PAY">Promise to pay</option><option value="NOTE">Note</option>
          </select></div>
        {type === 'CALL' && (
          <div className="f"><label htmlFor="case-f2">Outcome<Required /></label>
            <select id="case-f2" className={inputCls} value={outcome} onChange={(e) => setOutcome(e.target.value)} required aria-required>
              <option value="REACHED">Reached</option><option value="NO_ANSWER">No answer</option><option value="WRONG_NUMBER">Wrong number</option><option value="REFUSED_TO_PAY">Refused to pay</option>
            </select></div>
        )}
        {type === 'PROMISE_TO_PAY' && <>
          <div className="f"><label htmlFor="case-f3">Amount (₱)<Required /></label>
            <input id="case-f3" className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required aria-required placeholder={`Up to ${peso(d.totals?.overdueCentavos ?? d.case.overdueCentavos)}`} /></div>
          <div className="f"><label htmlFor="case-f4">Pay by<Required /></label>
            <input id="case-f4" className={inputCls} type="date" value={date} onChange={(e) => setDate(e.target.value)} required aria-required /></div>
          <p className="muted mb-3">Must be within 30 days and no more than the overdue amount.</p>
        </>}
        <div className="f"><label htmlFor="case-f5">Note{type === 'NOTE' && <Required />}</label>
            <textarea id="case-f5" className={inputCls} rows={2} value={note} onChange={(e) => setNote(e.target.value)} required={type === 'NOTE'} aria-required={type === 'NOTE'} /></div>
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <Button variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
      </form>
    </Card>
  );
}

function RestructurePanel({ d, user, onChange }: { d: CaseDetail; user: SessionUser; onChange: () => void }) {
  const [tenor, setTenor] = useState('36');
  const [rate, setRate] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Proposal | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const pending = d.proposals.find((p) => p.status === 'PENDING');
  const booked = d.proposals.find((p) => p.status === 'BOOKED');
  const canPropose = (user.role === 'COLLECTOR' || user.role === 'LOAN_OFFICER') && d.case.status === 'OPEN' && !pending;
  const canDecide = user.role === 'APPROVER' && pending && pending.proposedById !== user.id;

  async function propose(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      const body: Record<string, unknown> = { tenorMonths: Number(tenor), reason };
      if (rate.trim()) body.annualRateBps = Math.round(Number(rate) * 100);
      await api(`/collections/cases/${d.case.id}/restructure`, { method: 'POST', body: JSON.stringify(body) });
      setReason(''); onChange();
    } catch (err) { setMsg({ tone: 'error', text: errText(err) }); } finally { setBusy(false); }
  }
  async function approve() {
    if (!confirm) return;
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ replayed: boolean }>(`/collections/cases/${d.case.id}/restructure/${confirm.id}/approve`, { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey(confirm.id, 'restructure') } });
      clearIdempotencyKey(confirm.id, 'restructure');
      setMsg({ tone: 'ok', text: r.replayed ? 'Already rebooked by this request; nothing was done twice.' : 'Approved and rebooked in the core.' });
      setConfirm(null); onChange();
    } catch (err) { setMsg({ tone: err instanceof ApiError && err.status === 503 ? 'warn' : 'error', text: errText(err) }); setConfirm(null); } finally { setBusy(false); }
  }
  async function reject() {
    if (!pending) return;
    setBusy(true); setMsg(null);
    try { await api(`/collections/cases/${d.case.id}/restructure/${pending.id}/reject`, { method: 'POST', body: JSON.stringify({ note: rejectNote }) }); onChange(); }
    catch (err) { setMsg({ tone: 'error', text: errText(err) }); } finally { setBusy(false); }
  }

  const current = d.servicing?.lines.filter((l) => l.status === 'MISSED' || l.status === 'UPCOMING') ?? [];
  const shown = pending ?? booked;
  return (
    <Card title="Restructuring">
      {msg && <div className="mb-2"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      {shown && (
        <div className="mb-3">
          <p><b>{shown.status === 'PENDING' ? 'Awaiting approval' : `Rebooked (generation ${shown.generation})`}</b>: {peso(shown.principalCentavos)} over {shown.tenorMonths} months at {bps(shown.annualRateBps)}, first due {shown.firstDueDate}. Proposed by {shown.proposedByName}{shown.decidedByName && `, approved by ${shown.decidedByName}`}. Reason: {shown.reason}</p>
          <OldVsNew proposal={shown} current={current} />
        </div>
      )}
      {canDecide && pending && (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2"><Button variant="primary" disabled={busy} onClick={() => setConfirm(pending)}>Approve and rebook</Button></div>
          <div className="f"><label htmlFor="case-f6">Rejection note<Required /></label>
            <input id="case-f6" className={inputCls} value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} required aria-required /></div>
          <Button variant="danger" disabled={busy || rejectNote.trim().length < 3} onClick={reject}>Reject</Button>
        </div>
      )}
      {user.role === 'APPROVER' && pending && pending.proposedById === user.id && <Alert tone="info">You proposed this restructure; another approver must decide.</Alert>}
      {canPropose && (
        <form onSubmit={propose} className="grid gap-x-3 sm:grid-cols-3">
          <div className="f"><label htmlFor="case-f7">New tenor (months)<Required /></label>
            <input id="case-f7" className={inputCls} type="number" min={3} max={60} value={tenor} onChange={(e) => setTenor(e.target.value)} required aria-required /></div>
          <div className="f"><label htmlFor="case-f8">Rate % p.a. (optional)</label>
            <input id="case-f8" className={inputCls} inputMode="decimal" placeholder={`${d.loan.annualRateBps / 100}`} value={rate} onChange={(e) => setRate(e.target.value)} /></div>
          <div className="f sm:col-span-3"><label htmlFor="case-f9">Reason<Required /></label>
            <input id="case-f9" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} required aria-required minLength={3} /></div>
          <div className="sm:col-span-3"><Button variant="primary" disabled={busy}>Propose restructure of {peso(d.totals?.outstandingPrincipalCentavos ?? d.case.outstandingPrincipalCentavos)}</Button></div>
        </form>
      )}
      {!shown && !canPropose && <p className="muted">No restructure on this case.</p>}
      <ConfirmDialog open={!!confirm} title="Approve and rebook?" busy={busy} confirmLabel="Approve and rebook" onCancel={() => setConfirm(null)} onConfirm={approve}
        body={confirm && <p>The core closes the unpaid instalments and books {peso(confirm.principalCentavos)} over {confirm.tenorMonths} months at {bps(confirm.annualRateBps)}. A retry after a failure is safe.</p>} />
    </Card>
  );
}

function OldVsNew({ proposal, current }: { proposal: Proposal; current: SLine[] }) {
  const preview = proposal.newSchedule;
  const old = proposal.closedLines ?? current;
  const sum = (ls: SLine[], k: 'principalCentavos' | 'totalCentavos') => ls.reduce((a, l) => a + BigInt(l[k]), 0n);
  return (
    <div className="mt-2 grid gap-3 2xl:grid-cols-2">
      <div><p className="sec-t">Old (unpaid instalments{proposal.closedLines ? ', now closed' : ''})</p>
        <p className="muted mb-2">{old.length} lines · principal {peso(sum(old, 'principalCentavos'))}</p><Schedule lines={old} /></div>
      <div><p className="sec-t">New</p>
        {preview ? <><p className="muted mb-2">{preview.length} lines · principal {peso(sum(preview, 'principalCentavos'))} · total {peso(sum(preview, 'totalCentavos'))}</p><Schedule lines={preview} /></>
          : <p className="muted">Not available.</p>}</div>
    </div>
  );
}

function WriteOffPanel({ d, user, onChange }: { d: CaseDetail; user: SessionUser; onChange: () => void }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [receivedOn, setReceivedOn] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const rec = d.writeOffs.find((w) => w.status === 'RECOMMENDED');
  const approved = d.writeOffs.find((w) => w.status === 'APPROVED');
  const recovered = d.recoveries.reduce((a, r) => a + BigInt(r.amountCentavos), 0n);

  async function call(path: string, body: object, headers?: Record<string, string>) {
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ replayed?: boolean; stale?: boolean; message?: string }>(`/collections/cases/${d.case.id}/${path}`, { method: 'POST', body: JSON.stringify(body), headers });
      if (r?.stale && r.message) setMsg({ tone: 'error', text: r.message });
      else if (r?.replayed) setMsg({ tone: 'ok', text: 'This request had already been recorded; nothing was added twice.' });
      onChange(); return true;
    }
    catch (err) { setMsg({ tone: 'error', text: errText(err) }); return false; } finally { setBusy(false); }
  }
  const confirmWo = useConfirm();
  async function recovery(e: FormEvent) {
    e.preventDefault();
    const c = pesosToCentavos(amount);
    if (!c) { setMsg({ tone: 'error', text: 'Enter a peso amount greater than zero.' }); return; }
    if (await call('write-off/recoveries', { amountCentavos: c, receivedOn }, { 'Idempotency-Key': idempotencyKey(d.case.id, 'recovery') })) {
      clearIdempotencyKey(d.case.id, 'recovery'); setAmount('');
    }
  }

  return (
    <Card title="Write-off">
      {confirmWo.dialog}
      {msg && <div className="mb-2"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      {approved && (
        <div className="grid gap-2">
          <p>Written off <b>{peso(approved.amountCentavos)}</b> · recommended by {approved.recommendedByName}, approved by {approved.decidedByName}.</p>
          <p>Recovered {peso(recovered)} of {peso(approved.amountCentavos)}.</p>
          <ul className="hist">{d.recoveries.map((r) => <li key={r.id}>{r.receivedOn} · {peso(r.amountCentavos)} · {r.recordedByName}</li>)}</ul>
          {(user.role === 'COLLECTOR' || user.role === 'LOAN_OPERATIONS') && (
            <form onSubmit={recovery}>
              <div className="f"><label htmlFor="case-f10">Recovery amount (₱)<Required /></label>
            <input id="case-f10" className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required aria-required /></div>
              <div className="f"><label htmlFor="case-f11">Received on<Required /></label>
            <input id="case-f11" className={inputCls} type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} required aria-required /></div>
              <Button variant="primary" disabled={busy}>Record recovery</Button>
            </form>
          )}
        </div>
      )}
      {rec && (
        <div className="grid gap-2">
          <p>Recommended: write off <b>{peso(rec.amountCentavos)}</b> by {rec.recommendedByName}. Reason: {rec.reason}</p>
          {user.role === 'APPROVER' && rec.recommendedById !== user.id && <>
            <Button variant="danger" disabled={busy} onClick={() => confirmWo.ask('Approve this write-off?', <p>The loan is written off for {peso(rec.amountCentavos)} and the case closes; only recoveries can be recorded afterwards. The amount is re-checked against the core first.</p>, 'Approve write-off', () => call('write-off/approve', {}))}>Approve write-off</Button>
            <div className="f"><label htmlFor="case-f12">Rejection note<Required /></label>
            <input id="case-f12" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} required aria-required /></div>
            <Button disabled={busy || note.trim().length < 3} onClick={() => call('write-off/reject', { note })}>Reject</Button>
          </>}
        </div>
      )}
      {!approved && !rec && (user.role === 'COLLECTOR' && d.case.status === 'OPEN' ? (
        <form onSubmit={(e) => { e.preventDefault(); call('write-off', { reason }); }} className="grid gap-2">
          <p className="muted mb-3">Only for loans 91+ days past due. An approver within authority must approve.</p>
          <div className="f"><label htmlFor="case-f13">Reason<Required /></label>
            <textarea id="case-f13" className={inputCls} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required aria-required minLength={3} /></div>
          <Button variant="danger" disabled={busy}>Recommend write-off</Button>
        </form>
      ) : <p className="muted">No write-off on this case.</p>)}
    </Card>
  );
}
