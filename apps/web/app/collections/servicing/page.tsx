'use client';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Button, Card, inputCls, PageHeader, Pill, Required, useConfirm } from '@/components/ui';
import { api } from '@/lib/api';
import type { SLine, Snapshot } from '@/lib/collections';
import { peso, pesosToCentavos } from '@/lib/money';

const LINE_TONE: Record<NonNullable<SLine['status']>, 'ok' | 'bad' | '' | 'dark'> = { PAID: 'ok', MISSED: 'bad', UPCOMING: '', CLOSED: 'dark' };

interface DemoLoan { accountNumber: string; borrowerName: string; principalCentavos: string; tenorMonths: number }

/** Demo-only controls for the simulated core servicing feed (loan operations; hidden when DEMO_MODE=false). */
export default function ServicingDemo() {
  const [loans, setLoans] = useState<DemoLoan[]>([]);
  const [asOf, setAsOf] = useState('');
  const [newAsOf, setNewAsOf] = useState('');
  const [selected, setSelected] = useState('');
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [seqs, setSeqs] = useState<number[]>([]);
  const [amount, setAmount] = useState('');
  const confirm = useConfirm();
  const [msg, setMsg] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ asOf: string; loans: DemoLoan[] }>('/collections/demo/loans');
      setLoans(r.loans); setAsOf(r.asOf); setNewAsOf(r.asOf);
      setSelected((s) => s || r.loans[0]?.accountNumber || '');
    } catch (e) { setMsg({ tone: 'error', text: (e as Error).message }); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!selected) return;
    api<Snapshot>(`/collections/demo/loans/${selected}`).then((s) => { setSnap(s); setSeqs([]); }).catch((e) => setMsg({ tone: 'error', text: e.message }));
  }, [selected, asOf]);

  async function act(path: string, method: 'POST' | 'PUT', body: object, ok: string) {
    setMsg(null);
    try {
      const r = await api<Snapshot | { asOf: string }>(path, { method, body: JSON.stringify(body) });
      if ('lines' in r) { setSnap(r); setSeqs([]); } else setAsOf(r.asOf);
      setMsg({ tone: 'ok', text: ok });
    } catch (e) { setMsg({ tone: 'error', text: (e as Error).message }); }
  }
  function pay(e: FormEvent) {
    e.preventDefault();
    const c = pesosToCentavos(amount);
    if (!c) { setMsg({ tone: 'error', text: 'Enter a peso amount greater than zero.' }); return; }
    confirm.ask(`Record a payment of ${peso(c)}?`, <p>The simulated core applies it to the oldest missed instalments, interest first. It can't be reversed here.</p>, 'Record payment',
      () => act(`/collections/demo/loans/${selected}/payments`, 'POST', { amountCentavos: c }, `Payment of ${peso(c)} applied to the oldest missed instalments.`).then(() => setAmount('')));
  }

  return (
    <Shell>
      {confirm.dialog}
      <PageHeader eyebrow="Demo controls" title="Simulated core servicing"
        description="In production these events come from the core banking system. Instalments are paid by auto-debit on their due date unless marked missed. Run the delinquency job on the Collections queue after a change." />
      {msg && <div className="mb-3 max-w-3xl"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      <div className="grid max-w-4xl gap-4">
        <Card title="Business date (as-of)" aside={<span className="muted">Current: <b className="mono">{asOf}</b></span>}>
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); act('/collections/demo/as-of', 'PUT', { asOf: newAsOf }, `As-of date set to ${newAsOf}.`); }}>
            <div className="f" style={{ marginBottom: 0 }}>
              <label htmlFor="svc-asof">As of<Required /></label>
              <input id="svc-asof" className={inputCls} type="date" value={newAsOf} onChange={(e) => setNewAsOf(e.target.value)} required aria-required />
            </div>
            <Button variant="primary">Set date</Button>
          </form>
        </Card>
        <Card title="Loan">
          <div className="f">
            <label htmlFor="svc-loan">Booked loan<Required /></label>
            <select id="svc-loan" className={inputCls} value={selected} onChange={(e) => setSelected(e.target.value)} required aria-required>
              {loans.map((l) => <option key={l.accountNumber} value={l.accountNumber}>{l.borrowerName} · {l.accountNumber} · {peso(l.principalCentavos)} / {l.tenorMonths} mo</option>)}
            </select>
          </div>
          {snap && (
            <div className="card" style={{ maxHeight: 384, overflow: 'auto' }}>
              <table className="t">
                <thead><tr><th>Mark</th><th>Gen</th><th>#</th><th>Due</th><th className="r">Instalment</th><th className="r">Paid</th><th>Status</th></tr></thead>
                <tbody>{snap.lines.map((l, i) => {
                  const markable = l.generation === snap.generation && (l.status === 'UPCOMING' || l.status === 'PAID');
                  return (
                    <tr key={i} className="mono">
                      <td>{markable && <input type="checkbox" aria-label={`Mark instalment ${l.seq} missed`} checked={seqs.includes(l.seq)} onChange={(e) => setSeqs(e.target.checked ? [...seqs, l.seq] : seqs.filter((s) => s !== l.seq))} />}</td>
                      <td>{l.generation}</td><td>{l.seq}</td><td style={{ whiteSpace: 'nowrap' }}>{l.dueDate}</td><td className="r">{peso(l.totalCentavos)}</td><td className="r">{peso(l.paidCentavos)}</td>
                      <td>{l.status && <Pill tone={LINE_TONE[l.status]}>{l.status.toLowerCase()}</Pill>}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <Button disabled={!seqs.length} onClick={() => confirm.ask('Mark these instalments missed?', <p>Instalment(s) {seqs.join(', ')} become unpaid in the simulated core; the next delinquency run will move this loan's days past due.</p>, 'Mark missed', () => act(`/collections/demo/loans/${selected}/missed`, 'POST', { seqs }, `Instalment(s) ${seqs.join(', ')} marked missed.`))}>Mark selected missed</Button>
            <form onSubmit={pay} className="flex flex-wrap items-end gap-3">
              <div className="f" style={{ marginBottom: 0 }}>
                <label htmlFor="svc-pay">Payment (₱)<Required /></label>
                <input id="svc-pay" className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required aria-required />
              </div>
              <Button variant="primary" disabled={!selected}>Record payment</Button>
            </form>
          </div>
        </Card>
      </div>
    </Shell>
  );
}
