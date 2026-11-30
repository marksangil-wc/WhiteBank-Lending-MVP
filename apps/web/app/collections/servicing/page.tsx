'use client';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Button, Card, inputCls, Required, useConfirm } from '@/components/ui';
import { api } from '@/lib/api';
import type { Snapshot } from '@/lib/collections';
import { peso, pesosToCentavos } from '@/lib/money';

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
      <p className="text-xs font-bold uppercase tracking-widest text-amber-700">Demo controls</p>
      <h1 className="mb-1 text-2xl font-extrabold text-ink-800">Simulated core servicing</h1>
      <p className="mb-4 max-w-2xl text-sm">In production these events come from the core banking system. Instalments are paid by auto-debit on their due date unless marked missed. Run the delinquency job on the Collections queue after a change.</p>
      {msg && <div className="mb-3 max-w-3xl"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      <div className="grid max-w-4xl gap-4">
        <Card title="Business date (as-of)">
          <form className="flex flex-wrap items-end gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); act('/collections/demo/as-of', 'PUT', { asOf: newAsOf }, `As-of date set to ${newAsOf}.`); }}>
            <label className="grid gap-1"><span>As of<Required /></span><input className={inputCls} type="date" value={newAsOf} onChange={(e) => setNewAsOf(e.target.value)} required aria-required /></label>
            <Button variant="primary">Set date</Button><span className="text-xs">Current: <b>{asOf}</b></span>
          </form>
        </Card>
        <Card title="Loan">
          <label className="grid gap-1 text-sm"><span>Booked loan<Required /></span>
            <select className={inputCls} value={selected} onChange={(e) => setSelected(e.target.value)} required aria-required>
              {loans.map((l) => <option key={l.accountNumber} value={l.accountNumber}>{l.borrowerName} · {l.accountNumber} · {peso(l.principalCentavos)} / {l.tenorMonths} mo</option>)}
            </select>
          </label>
          {snap && (
            <div className="mt-3 max-h-96 overflow-auto">
              <table className="w-full text-sm [&_td]:whitespace-nowrap [&_td]:px-2 [&_th]:px-2 [&_td]:py-1">
                <thead className="text-left text-xs uppercase text-slate-500"><tr><th>Mark</th><th>Gen</th><th>#</th><th>Due</th><th className="text-right">Instalment</th><th className="text-right">Paid</th><th>Status</th></tr></thead>
                <tbody>{snap.lines.map((l, i) => {
                  const markable = l.generation === snap.generation && (l.status === 'UPCOMING' || l.status === 'PAID');
                  return (
                    <tr key={i} className="border-t border-slate-100 tabular-nums">
                      <td>{markable && <input type="checkbox" aria-label={`Mark instalment ${l.seq} missed`} checked={seqs.includes(l.seq)} onChange={(e) => setSeqs(e.target.checked ? [...seqs, l.seq] : seqs.filter((s) => s !== l.seq))} />}</td>
                      <td>{l.generation}</td><td>{l.seq}</td><td>{l.dueDate}</td><td className="text-right">{peso(l.totalCentavos)}</td><td className="text-right">{peso(l.paidCentavos)}</td><td>{l.status?.toLowerCase()}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-end gap-2 text-sm">
            <Button disabled={!seqs.length} onClick={() => confirm.ask('Mark these instalments missed?', <p>Instalment(s) {seqs.join(', ')} become unpaid in the simulated core; the next delinquency run will move this loan's days past due.</p>, 'Mark missed', () => act(`/collections/demo/loans/${selected}/missed`, 'POST', { seqs }, `Instalment(s) ${seqs.join(', ')} marked missed.`))}>Mark selected missed</Button>
            <form onSubmit={pay} className="flex items-end gap-2">
              <label className="grid gap-1"><span>Payment (₱)<Required /></span><input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required aria-required /></label>
              <Button variant="primary" disabled={!selected}>Record payment</Button>
            </form>
          </div>
        </Card>
      </div>
    </Shell>
  );
}
