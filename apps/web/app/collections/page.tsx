'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Button } from '@/components/ui';
import { api } from '@/lib/api';
import { BUCKET_STYLE, CASE_STATUS_LABEL, type CollectionCase } from '@/lib/collections';
import { peso } from '@/lib/money';
import { getUser } from '@/lib/session';

export default function CollectionsQueue() {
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

  return (
    <Shell>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-amber-700">Collections</p>
          <h1 className="text-2xl font-extrabold text-ink-800">Collector queue</h1>
        </div>
        {canRun && (
          <div className="flex gap-2">
            <Button onClick={() => run('run-delinquency')} disabled={busy}>Run delinquency job</Button>
            <Button onClick={() => run('run-reminders')} disabled={busy}>Send today&apos;s reminders</Button>
          </div>
        )}
      </div>
      <div className="mb-3 flex gap-1 border-b border-slate-200">
        {(['OPEN', 'ALL'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-bold ${tab === t ? 'border-amber-500 text-ink-800' : 'border-transparent text-slate-500'}`}>
            {t === 'OPEN' ? 'Open cases' : 'All cases'}
          </button>
        ))}
      </div>
      {msg && <div className="mb-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      {!cases && !msg && <p className="text-sm">Loading…</p>}
      {cases && cases.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm">No collection cases. Run the delinquency job to check booked loans.</p>}
      {cases && cases.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
              <tr><th className="px-3 py-2">Borrower</th><th className="px-3 py-2">Account</th><th className="px-3 py-2">Bucket</th><th className="px-3 py-2 text-right">DPD</th><th className="px-3 py-2 text-right">Overdue</th><th className="px-3 py-2 text-right">Principal balance</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Next action</th></tr>
            </thead>
            <tbody>
              {cases.map((c) => (
                <tr key={c.id} className="border-t border-slate-100 hover:bg-amber-50">
                  <td className="px-3 py-2 font-semibold"><Link className="text-amber-700 hover:underline" href={`/collections/${c.id}`}>{c.borrowerName}</Link></td>
                  <td className="px-3 py-2 font-mono text-xs">{c.accountNumber}</td>
                  <td className="px-3 py-2">{c.bucket ? <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${BUCKET_STYLE[c.bucket]}`}>{c.bucket} days</span> : '—'}</td>
                  <td className="px-3 py-2 text-right font-bold tabular-nums">{c.dpd}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{peso(c.overdueCentavos)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{peso(c.outstandingPrincipalCentavos)}</td>
                  <td className="px-3 py-2">{CASE_STATUS_LABEL[c.status]}</td>
                  <td className="px-3 py-2 text-xs">{c.nextAction}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}
