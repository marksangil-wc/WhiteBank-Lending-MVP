'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Button, Card, ConfirmDialog, inputCls, Required, useConfirm } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { bps, BUCKET_STYLE, CASE_STATUS_LABEL, type CaseDetail, type Proposal, type SLine } from '@/lib/collections';
import { peso, pesosToCentavos } from '@/lib/money';
import { clearIdempotencyKey, getUser, idempotencyKey, type SessionUser } from '@/lib/session';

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

  if (!d || !user) return <Shell>{error ? <Alert>{error}</Alert> : <p className="text-sm">Loading…</p>}</Shell>;
  const c = d.case;
  const open = c.status === 'OPEN';
  const role = user.role;

  return (
    <Shell>
      <Link href="/collections" className="text-sm text-amber-700 hover:underline">← Collector queue</Link>
      <div className="mb-4 mt-1 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-amber-700">Collection case · {c.accountNumber}</p>
          <h1 className="text-2xl font-extrabold text-ink-800">{c.borrowerName}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-bold">{CASE_STATUS_LABEL[c.status]}</span>
          {c.bucket && <span className={`rounded-full px-2.5 py-0.5 font-bold ${BUCKET_STYLE[c.bucket]}`}>{c.bucket} days</span>}
          <span className="font-mono font-bold">{d.totals?.dpd ?? c.dpd} DPD</span>
        </div>
      </div>
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {d.servicingError && <div className="mb-3"><Alert tone="warn">{d.servicingError} Figures below are from the last delinquency run ({c.asOf}).</Alert></div>}

      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Stat label="Overdue" value={peso(d.totals?.overdueCentavos ?? c.overdueCentavos)} />
        <Stat label="Principal balance" value={peso(d.totals?.outstandingPrincipalCentavos ?? c.outstandingPrincipalCentavos)} />
        <Stat label="Booked loan" value={`${peso(d.loan.principalCentavos)} · ${d.loan.tenorMonths} mo`} />
        <Stat label="As of" value={d.servicing?.asOf ?? c.asOf} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid min-w-0 gap-4">
          <Card title="Repayment schedule (from the core)" aside={d.servicing && <span className="text-xs">Schedule generation {d.servicing.generation}</span>}>
            {d.servicing ? <Schedule lines={d.servicing.lines} /> : <p className="text-sm">Unavailable while the servicing feed is down.</p>}
          </Card>
          <Card title="Actions log">
            {d.actions.length === 0 ? <p className="text-sm">No actions yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {d.actions.map((a) => (
                  <li key={a.id} className="py-2">
                    <span className="font-bold">{a.type === 'PROMISE_TO_PAY' ? 'Promise to pay' : a.type === 'CALL' ? 'Call' : 'Note'}</span>
                    {a.outcome && <> · {a.outcome.replace(/_/g, ' ').toLowerCase()}</>}
                    {a.promiseAmountCentavos && <> · {peso(a.promiseAmountCentavos)} by {a.promiseDate}</>}
                    {a.note && <> · {a.note}</>}
                    <div className="text-xs text-slate-500">{a.actorName} · {new Date(a.occurredAt).toLocaleString()}</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Reminders sent">
            {d.reminders.length === 0 ? <p className="text-sm">None yet.</p> : (
              <table className="w-full text-sm [&_td]:whitespace-nowrap [&_td]:px-2 [&_th]:px-2 [&_td]:py-1">
                <thead className="text-left text-xs uppercase text-slate-500"><tr><th>Day</th><th>Channel</th><th>Template</th><th>Status</th><th>Reference</th></tr></thead>
                <tbody>{d.reminders.map((r) => (
                  <tr key={r.id} className="border-t border-slate-100"><td>{r.sentOn}</td><td>{r.channel}</td><td>{r.template}</td>
                    <td className={r.status === 'SENT' ? 'text-emerald-700' : 'text-red-700'}>{r.status}{r.attempts > 1 ? ` (${r.attempts} attempts)` : ''}</td><td className="font-mono text-xs">{r.reference ?? r.error}</td></tr>
                ))}</tbody>
              </table>
            )}
          </Card>
          <RestructurePanel d={d} user={user} onChange={load} />
          <Card title="Case history">
            <ul className="space-y-1 text-xs">
              {d.activity.map((e) => <li key={e.id}><span className="font-mono">{new Date(e.createdAt).toLocaleString()}</span> · <b>{e.action.replace(/^COLLECTION_/, '').replace(/_/g, ' ').toLowerCase()}</b> · {e.actorLabel}</li>)}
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

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-xs font-bold uppercase text-slate-500">{label}</p><p className="text-lg font-extrabold tabular-nums text-ink-800">{value}</p></div>;
}

const LINE_STYLE: Record<NonNullable<SLine['status']>, string> = { PAID: 'text-emerald-700', MISSED: 'font-bold text-red-700', UPCOMING: 'text-slate-600', CLOSED: 'text-slate-400 line-through' };

function Schedule({ lines }: { lines: SLine[] }) {
  return (
    <div className="max-h-96 overflow-auto">
      <table className="w-full text-sm [&_td]:whitespace-nowrap [&_td]:px-2 [&_th]:px-2 [&_td]:py-1">
        <thead className="sticky top-0 bg-white text-left text-xs uppercase text-slate-500"><tr><th>#</th><th>Due</th><th className="text-right">Principal</th><th className="text-right">Interest</th><th className="text-right">Instalment</th>{lines[0]?.status && <><th className="text-right">Paid</th><th>Status</th></>}</tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={`${i}-${l.seq}`} className="border-t border-slate-100 tabular-nums">
            <td>{l.seq}</td><td>{l.dueDate}</td><td className="text-right">{peso(l.principalCentavos)}</td><td className="text-right">{peso(l.interestCentavos)}</td><td className="text-right">{peso(l.totalCentavos)}</td>
            {l.status && <><td className="text-right">{peso(l.paidCentavos)}</td><td className={LINE_STYLE[l.status]}>{l.status.toLowerCase()}</td></>}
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
      <p className="mb-2 text-xs">Contact rules: calls {d.contact.hours}, at most {d.contact.maxCallsPerDay} per day. Calls today: <b>{d.contact.callsToday}</b>{!d.contact.withinHours && <span className="font-bold text-red-700"> · outside contact hours now</span>}</p>
      <form onSubmit={submit} className="grid gap-2 text-sm">
        <label className="grid gap-1"><span>Type<Required /></span>
          <select className={inputCls} value={type} onChange={(e) => setType(e.target.value as typeof type)} required aria-required>
            <option value="CALL">Call</option><option value="PROMISE_TO_PAY">Promise to pay</option><option value="NOTE">Note</option>
          </select>
        </label>
        {type === 'CALL' && (
          <label className="grid gap-1"><span>Outcome<Required /></span>
            <select className={inputCls} value={outcome} onChange={(e) => setOutcome(e.target.value)} required aria-required>
              <option value="REACHED">Reached</option><option value="NO_ANSWER">No answer</option><option value="WRONG_NUMBER">Wrong number</option><option value="REFUSED_TO_PAY">Refused to pay</option>
            </select>
          </label>
        )}
        {type === 'PROMISE_TO_PAY' && <>
          <label className="grid gap-1"><span>Amount (₱)<Required /></span>
            <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required aria-required placeholder={`Up to ${peso(d.totals?.overdueCentavos ?? d.case.overdueCentavos)}`} /></label>
          <label className="grid gap-1"><span>Pay by<Required /></span>
            <input className={inputCls} type="date" value={date} onChange={(e) => setDate(e.target.value)} required aria-required /></label>
          <p className="text-xs">Must be within 30 days and no more than the overdue amount.</p>
        </>}
        <label className="grid gap-1"><span>Note{type === 'NOTE' && <Required />}</span>
          <textarea className={inputCls} rows={2} value={note} onChange={(e) => setNote(e.target.value)} required={type === 'NOTE'} aria-required={type === 'NOTE'} /></label>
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
        <div className="mb-3 text-sm">
          <p><b>{shown.status === 'PENDING' ? 'Awaiting approval' : `Rebooked (generation ${shown.generation})`}</b>: {peso(shown.principalCentavos)} over {shown.tenorMonths} months at {bps(shown.annualRateBps)}, first due {shown.firstDueDate}. Proposed by {shown.proposedByName}{shown.decidedByName && `, approved by ${shown.decidedByName}`}. Reason: {shown.reason}</p>
          <OldVsNew proposal={shown} current={current} />
        </div>
      )}
      {canDecide && pending && (
        <div className="grid gap-2 text-sm">
          <div className="flex flex-wrap gap-2"><Button variant="primary" disabled={busy} onClick={() => setConfirm(pending)}>Approve and rebook</Button></div>
          <label className="grid gap-1"><span>Rejection note<Required /></span><input className={inputCls} value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} required aria-required /></label>
          <Button variant="danger" disabled={busy || rejectNote.trim().length < 3} onClick={reject}>Reject</Button>
        </div>
      )}
      {user.role === 'APPROVER' && pending && pending.proposedById === user.id && <Alert tone="info">You proposed this restructure; another approver must decide.</Alert>}
      {canPropose && (
        <form onSubmit={propose} className="grid gap-2 text-sm sm:grid-cols-3">
          <label className="grid gap-1"><span>New tenor (months)<Required /></span><input className={inputCls} type="number" min={3} max={60} value={tenor} onChange={(e) => setTenor(e.target.value)} required aria-required /></label>
          <label className="grid gap-1"><span>Rate % p.a. (optional)</span><input className={inputCls} inputMode="decimal" placeholder={`${d.loan.annualRateBps / 100}`} value={rate} onChange={(e) => setRate(e.target.value)} /></label>
          <label className="grid gap-1 sm:col-span-3"><span>Reason<Required /></span><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} required aria-required minLength={3} /></label>
          <div className="sm:col-span-3"><Button variant="primary" disabled={busy}>Propose restructure of {peso(d.totals?.outstandingPrincipalCentavos ?? d.case.outstandingPrincipalCentavos)}</Button></div>
        </form>
      )}
      {!shown && !canPropose && <p className="text-sm">No restructure on this case.</p>}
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
      <div><p className="text-xs font-bold uppercase text-slate-500">Old (unpaid instalments{proposal.closedLines ? ', now closed' : ''})</p>
        <p className="text-xs">{old.length} lines · principal {peso(sum(old, 'principalCentavos'))}</p><Schedule lines={old} /></div>
      <div><p className="text-xs font-bold uppercase text-slate-500">New</p>
        {preview ? <><p className="text-xs">{preview.length} lines · principal {peso(sum(preview, 'principalCentavos'))} · total {peso(sum(preview, 'totalCentavos'))}</p><Schedule lines={preview} /></>
          : <p className="text-xs">Not available.</p>}</div>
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
        <div className="grid gap-2 text-sm">
          <p>Written off <b>{peso(approved.amountCentavos)}</b> · recommended by {approved.recommendedByName}, approved by {approved.decidedByName}.</p>
          <p>Recovered {peso(recovered)} of {peso(approved.amountCentavos)}.</p>
          <ul className="text-xs">{d.recoveries.map((r) => <li key={r.id}>{r.receivedOn} · {peso(r.amountCentavos)} · {r.recordedByName}</li>)}</ul>
          {(user.role === 'COLLECTOR' || user.role === 'LOAN_OPERATIONS') && (
            <form onSubmit={recovery} className="grid gap-2">
              <label className="grid gap-1"><span>Recovery amount (₱)<Required /></span><input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required aria-required /></label>
              <label className="grid gap-1"><span>Received on<Required /></span><input className={inputCls} type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} required aria-required /></label>
              <Button variant="primary" disabled={busy}>Record recovery</Button>
            </form>
          )}
        </div>
      )}
      {rec && (
        <div className="grid gap-2 text-sm">
          <p>Recommended: write off <b>{peso(rec.amountCentavos)}</b> by {rec.recommendedByName}. Reason: {rec.reason}</p>
          {user.role === 'APPROVER' && rec.recommendedById !== user.id && <>
            <Button variant="danger" disabled={busy} onClick={() => confirmWo.ask('Approve this write-off?', <p>The loan is written off for {peso(rec.amountCentavos)} and the case closes; only recoveries can be recorded afterwards. The amount is re-checked against the core first.</p>, 'Approve write-off', () => call('write-off/approve', {}))}>Approve write-off</Button>
            <label className="grid gap-1"><span>Rejection note<Required /></span><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} required aria-required /></label>
            <Button disabled={busy || note.trim().length < 3} onClick={() => call('write-off/reject', { note })}>Reject</Button>
          </>}
        </div>
      )}
      {!approved && !rec && (user.role === 'COLLECTOR' && d.case.status === 'OPEN' ? (
        <form onSubmit={(e) => { e.preventDefault(); call('write-off', { reason }); }} className="grid gap-2 text-sm">
          <p className="text-xs">Only for loans 91+ days past due. An approver within authority must approve.</p>
          <label className="grid gap-1"><span>Reason<Required /></span><textarea className={inputCls} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required aria-required minLength={3} /></label>
          <Button variant="danger" disabled={busy}>Recommend write-off</Button>
        </form>
      ) : <p className="text-sm">No write-off on this case.</p>)}
    </Card>
  );
}
