'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import type { Decision } from '@/lib/types';
import { Button, Card } from './ui';

const OUTCOME = { AUTO_APPROVE: ['Auto-approve', 'bg-emerald-50 text-emerald-800'], REFER: ['Refer to manual review', 'bg-amber-50 text-amber-800'], AUTO_DECLINE: ['Auto-decline', 'bg-red-50 text-red-800'] } as const;
const RULE = { PASS: 'text-emerald-700', FAIL: 'text-red-700', REFER: 'text-amber-700' } as const;

export function DecisionCard({ caseId, decision: d }: { caseId: string; decision: Decision }) {
  const [rep, setRep] = useState<string | null>(null);
  const [o, cls] = OUTCOME[d.outcome];
  const bureau = d.inputs.bureau as Record<string, unknown>;

  async function reproduce() {
    try {
      const r = await api<{ reproducible: boolean; reason?: string; rerun?: { outcome: string; score: number | null } }>(`/applications/${caseId}/decisions/${d.id}/reproduce`);
      setRep(r.reproducible ? `Reproduced: same outcome (${r.rerun?.outcome}, score ${r.rerun?.score ?? '—'}) from the stored inputs.` : `Not reproduced: ${r.reason ?? JSON.stringify(r.rerun)}`);
    } catch (e) { setRep((e as Error).message); }
  }

  return (
    <Card title="Automated decision" aside={<span className="font-mono text-xs">{d.rulesetVersion} · {d.scorecardVersion}</span>}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={`rounded-full px-3 py-1 text-sm font-extrabold ${cls}`}>{o}</span>
        <span className="text-sm">Score <b className="text-ink-800">{d.score ?? '—'}</b>{d.grade && <> · Grade <b className="text-ink-800">{d.grade}</b></>}</span>
        {'unavailable' in bureau
          ? <span className="rounded bg-red-50 px-2 text-xs font-bold text-red-700">Bureau unavailable ({String(bureau.unavailable)})</span>
          : <span className="text-xs">Bureau score {String(bureau.bureauScore)} · {String(bureau.tradelines)} tradelines <span className="rounded bg-amber-100 px-1 font-bold text-amber-900">SIMULATED</span></span>}
      </div>
      {d.reasonCodes.length > 0 && (
        <div className="mt-3">
          <h3 className="text-xs font-bold uppercase tracking-wider">Reason codes</h3>
          <ul className="mt-1 space-y-1 text-sm">
            {d.reasonCodes.map((r) => <li key={r.code}><span className="mr-2 rounded bg-slate-100 px-1.5 font-mono text-xs">{r.code}</span>{r.text}</li>)}
          </ul>
        </div>
      )}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-slate-500"><tr><th className="py-1 pr-2">Rule</th><th className="py-1 pr-2">Result</th><th className="py-1">Detail</th></tr></thead>
          <tbody>
            {d.ruleResults.map((r) => (
              <tr key={r.code} className="border-t border-slate-100"><td className="py-1 pr-2">{r.name}</td><td className={`py-1 pr-2 font-bold ${RULE[r.outcome]}`}>{r.outcome}</td><td className="py-1 text-xs">{r.detail}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {d.shadow && (
        <p className="mt-3 rounded-lg border border-dashed border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800">
          Shadow ({d.shadow.version}, not acted on): would have been <b>{d.shadow.outcome.replace('_', ' ').toLowerCase()}</b>{d.shadow.score !== null && <> at score {d.shadow.score}</>}
          {d.shadow.outcome === d.outcome ? ' — agrees.' : ' — disagrees.'}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button onClick={reproduce}>Reproduce from stored inputs</Button>
        <span className="text-xs">Decided {new Date(d.createdAt).toLocaleString()}</span>
      </div>
      {rep && <p className="mt-2 text-sm" role="status">{rep}</p>}
    </Card>
  );
}
