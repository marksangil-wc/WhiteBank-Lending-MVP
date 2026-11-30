'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import type { Decision } from '@/lib/types';
import { Button, Card, Pill } from './ui';
import { SimTag } from './case-extras';

const OUTCOME = { AUTO_APPROVE: ['Auto-approve', 'ok'], REFER: ['Refer to manual review', 'warn'], AUTO_DECLINE: ['Auto-decline', 'bad'] } as const;
const RULE = { PASS: ['p', '✓'], FAIL: ['f', '✗'], REFER: ['w', '!'] } as const;
const GRADES = ['A', 'B', 'C', 'D', 'E'];

export function DecisionCard({ caseId, decision: d }: { caseId: string; decision: Decision }) {
  const [rep, setRep] = useState<string | null>(null);
  const [o, tone] = OUTCOME[d.outcome];
  const bureau = d.inputs.bureau as Record<string, unknown>;

  async function reproduce() {
    try {
      const r = await api<{ reproducible: boolean; reason?: string; rerun?: { outcome: string; score: number | null } }>(`/applications/${caseId}/decisions/${d.id}/reproduce`);
      setRep(r.reproducible ? `Reproduced: same outcome (${r.rerun?.outcome}, score ${r.rerun?.score ?? '—'}) from the stored inputs.` : `Not reproduced: ${r.reason ?? JSON.stringify(r.rerun)}`);
    } catch (e) { setRep((e as Error).message); }
  }

  return (
    <Card title="Automated decision" aside={<span className="tag mono">{d.rulesetVersion} · {d.scorecardVersion}</span>}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="score">
          <div>
            <div className="sec-t" style={{ margin: 0 }}>Score</div>
            <div className="big">{d.score ?? '—'}</div>
          </div>
          {d.grade && <span className={`grade ${GRADES.includes(d.grade) ? d.grade : ''}`} role="img" aria-label={`Grade ${d.grade}`}>{d.grade}</span>}
        </div>
        <Pill tone={tone}>{o}</Pill>
      </div>
      <p className="mt-2 text-sm">
        {'unavailable' in bureau
          ? <Pill tone="bad">Bureau unavailable ({String(bureau.unavailable)})</Pill>
          : <span className="muted">Bureau score <b className="strong">{String(bureau.bureauScore)}</b> · {String(bureau.tradelines)} tradelines <SimTag>SIMULATED</SimTag></span>}
      </p>
      {d.reasonCodes.length > 0 && (
        <>
          <h4 className="sec-t">Reason codes</h4>
          <ul className="grid gap-1 text-sm">
            {d.reasonCodes.map((r) => <li key={r.code}><span className="chip neg mono">{r.code}</span>{r.text}</li>)}
          </ul>
        </>
      )}
      <h4 className="sec-t">Rule results</h4>
      <div role="list" aria-label="Rule results">
        {d.ruleResults.map((r) => {
          const [ic, mark] = RULE[r.outcome];
          return (
            <div key={r.code} role="listitem" className="rr">
              <span className={`ic ${ic}`} aria-hidden>{mark}</span>
              <span className="min-w-0"><span className="strong">{r.name}</span><br /><span className="muted text-xs">{r.detail}</span></span>
              <span className="v">{r.outcome}</span>
            </div>
          );
        })}
      </div>
      {d.shadow && (
        <div className="sim mt-3">
          <h4>Shadow ({d.shadow.version}, not acted on)</h4>
          <p>Would have been <b>{d.shadow.outcome.replace('_', ' ').toLowerCase()}</b>{d.shadow.score !== null && <> at score {d.shadow.score}</>}
          {d.shadow.outcome === d.outcome ? ' — agrees.' : ' — disagrees.'}</p>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button onClick={reproduce}>Reproduce from stored inputs</Button>
        <span className="muted text-xs">Decided {new Date(d.createdAt).toLocaleString()}</span>
      </div>
      {rep && <p className="mt-2 text-sm" role="status">{rep}</p>}
    </Card>
  );
}
