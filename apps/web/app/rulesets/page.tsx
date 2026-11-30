'use client';
import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Button, Card, ConfirmDialog, Empty, inputCls, Kpi, PageHeader, Pill, Required } from '@/components/ui';
import { api } from '@/lib/api';
import { getUser } from '@/lib/session';
import type { ConfigEvent, Product, Ruleset, RulesetParams } from '@/lib/types';

type Editable = Omit<RulesetParams, 'version'>;
const FIELDS: Array<{ k: keyof Editable; label: string; hint: string }> = [
  { k: 'approveFrom', label: 'Auto-approve from score', hint: 'score ≥ this auto-approves' },
  { k: 'referFrom', label: 'Refer from score', hint: 'below this declines' },
  { k: 'dtiCapBps', label: 'DTI cap (bps)', hint: '4000 = 40%' },
  { k: 'thinFileTradelines', label: 'Thin file below (tradelines)', hint: '' },
  { k: 'ageMin', label: 'Minimum age', hint: '' },
  { k: 'ageMax', label: 'Maximum age', hint: '' },
  { k: 'incomeMismatchBps', label: 'Income mismatch (bps)', hint: '1000 = 10%' },
  { k: 'ltvCapBps', label: 'Home loan LTV cap (bps)', hint: '8000 = 80%' },
];
const STATUS_TONE: Record<Ruleset['status'], 'ok' | 'info' | 'warn' | '' | 'dark' | 'bad'> = {
  LIVE: 'ok', SHADOW: 'info', PENDING_APPROVAL: 'warn', DRAFT: '', RETIRED: 'dark', REJECTED: 'bad',
};

/** PRD F8: change policy thresholds safely — draft, test, second-user approval, shadow, live, kill switch. */
export default function Rulesets() {
  const me = typeof window !== 'undefined' ? getUser() : null;
  const [rows, setRows] = useState<Ruleset[]>([]);
  const [events, setEvents] = useState<ConfigEvent[]>([]);
  const [product, setProduct] = useState<Product & { automationPaused?: boolean }>();
  const [form, setForm] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);
  const [shadow, setShadow] = useState<Record<string, { decisions: number; agree: number; disagree: number; disagreements: Record<string, number> }>>({});
  const [pending, setPending] = useState<{ title: string; body: string; label: string; run: () => Promise<unknown> } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [r, e, p] = await Promise.all([api<Ruleset[]>('/rulesets'), api<ConfigEvent[]>('/config-events'), api<Array<Product & { automationPaused?: boolean }>>('/products')]);
      setRows(r); setEvents(e); setProduct(p.find((x) => x.code === 'PL-STD') ?? p[0]);
      const live = r.find((x) => x.status === 'LIVE');
      if (live) setForm((f) => (Object.keys(f).length ? f : Object.fromEntries(FIELDS.map(({ k }) => [k, String(live.params[k] ?? '')]))));
      // Rebuilt on every load, so a ruleset that left SHADOW no longer shows a report.
      const reports: typeof shadow = {};
      for (const s of r.filter((x) => x.status === 'SHADOW')) {
        reports[s.id] = await api<{ decisions: number; agree: number; disagree: number; disagreements: Record<string, number> }>(`/rulesets/${s.id}/shadow-report`);
      }
      setShadow(reports);
    } catch (e) { setMsg({ tone: 'error', text: (e as Error).message }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = (title: string, body: string, label: string, run: () => Promise<unknown>) => setPending({ title, body, label, run });
  async function runPending() {
    if (!pending) return;
    setBusy(true); setMsg(null);
    try { await pending.run(); setMsg({ tone: 'ok', text: `${pending.label}: done` }); } catch (e) { setMsg({ tone: 'error', text: (e as Error).message }); }
    finally { setBusy(false); setPending(null); load(); }
  }
  const post = (path: string, body?: object) => api(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });

  function draft(ev: React.FormEvent) {
    ev.preventDefault();
    const params = Object.fromEntries(FIELDS.map(({ k }) => [k, Number(form[k])]));
    if (Object.values(params).some((v) => !Number.isInteger(v))) return setMsg({ tone: 'error', text: 'Every threshold must be a whole number' });
    act('Create a draft ruleset?', 'Drafts change nothing until they are tested, submitted and approved by another credit-risk user.', 'Create draft', () => post('/rulesets', { ...params, notes }));
  }

  return (
    <Shell>
      <PageHeader eyebrow="Configuration" title="Rules and kill switch"
        description="Policy thresholds are versioned. A change is drafted, tested against past decisions, approved by a second credit-risk user, optionally run in shadow, then made live. Applications keep the version that was live when they were created." />
      {msg && <div className="mb-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      <div className="grid g4 mb-4 gap-3">
        <Kpi label="Live" value={rows.find((x) => x.status === 'LIVE')?.version ?? '—'} />
        <Kpi label="In shadow" value={rows.filter((x) => x.status === 'SHADOW').length} />
        <Kpi label="Awaiting approval" value={rows.filter((x) => x.status === 'PENDING_APPROVAL').length} />
        <Kpi label="Drafts" value={rows.filter((x) => x.status === 'DRAFT').length} />
      </div>
      <div className="split">
        <div className="grid min-w-0 gap-4">
          {product && (
            <Card title={`Kill switch · ${product.name}`}>
              <div className="flex flex-wrap items-center gap-3">
                {product.automationPaused
                  ? <Alert tone="error">Automatic decisions are PAUSED: every new case goes to manual review (sanctions and age still decline).</Alert>
                  : <Pill tone="ok">Automatic decisions are on.</Pill>}
                <Button variant={product.automationPaused ? 'primary' : 'danger'} onClick={() => act(product.automationPaused ? 'Resume automatic decisions?' : 'Pause all automatic decisions?', product.automationPaused ? 'New cases are decided automatically again.' : 'Takes effect immediately: every new decision for this product goes to manual review.', product.automationPaused ? 'Resume' : 'Pause', () => post(`/products/${product.id}/kill-switch`, { paused: !product.automationPaused }))}>
                  {product.automationPaused ? 'Resume automation' : 'Pause automation'}
                </Button>
              </div>
            </Card>
          )}
          {rows.map((r) => {
            const mine = r.createdBy?.id === me?.id;
            return (
              <Card key={r.id} title={r.version} aside={<Pill tone={STATUS_TONE[r.status]}>{r.status.replace('_', ' ')}</Pill>}>
                <div className="grid gap-3">
                  {r.notes && <p>“{r.notes}”</p>}
                  <dl className="kv">
                    {FIELDS.map(({ k, label }) => <div key={k} className="fld"><dt>{label}</dt><dd className="mono">{r.params[k] ?? '—'}</dd></div>)}
                  </dl>
                  <p className="muted">Drafted by {r.createdBy?.name ?? 'system'}{r.approvedBy && <> · approved by {r.approvedBy.name}</>}</p>
                  {r.testReport && (
                    <div>
                      <p className="sec-t" style={{ marginTop: 0 }}>Test harness</p>
                      <p className="muted mb-2">{r.testReport.total} past decisions replayed, {r.testReport.changed} would change.</p>
                      {Object.keys(r.testReport.transitions).length > 0 && (
                        <div className="diff">{Object.entries(r.testReport.transitions).map(([k, n]) => <div key={k} className="m">{k}: {n}</div>)}</div>
                      )}
                    </div>
                  )}
                  {shadow[r.id] && (
                    <div>
                      <p className="sec-t" style={{ marginTop: 0 }}>Shadow report</p>
                      <p className="muted mb-2">{shadow[r.id].decisions} live decisions, {shadow[r.id].agree} agree, {shadow[r.id].disagree} disagree</p>
                      {Object.keys(shadow[r.id].disagreements).length > 0 && (
                        <div className="diff">{Object.entries(shadow[r.id].disagreements).map(([k, n]) => <div key={k} className="m">{k}: {n}</div>)}</div>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {r.status === 'DRAFT' && mine && <Button onClick={() => act(`Test ${r.version}?`, 'Replays every stored decision with these thresholds and shows what would change. Nothing is changed.', 'Run test', () => post(`/rulesets/${r.id}/test`))}>Run test harness</Button>}
                    {r.status === 'DRAFT' && mine && <Button variant="primary" disabled={!r.testReport} onClick={() => act(`Submit ${r.version} for approval?`, 'Another credit-risk user must approve it.', 'Submit', () => post(`/rulesets/${r.id}/submit`))}>Submit for approval</Button>}
                    {r.status === 'PENDING_APPROVAL' && !mine && <Button onClick={() => act(`Approve ${r.version} into shadow?`, 'It runs alongside the live ruleset on every new decision and records what it would have decided, without acting.', 'Approve to shadow', () => post(`/rulesets/${r.id}/approve`, { mode: 'SHADOW' }))}>Approve to shadow</Button>}
                    {(r.status === 'PENDING_APPROVAL' || (r.status === 'SHADOW' && r.approvedBy?.id !== me?.id)) && !mine && <Button variant="primary" onClick={() => act(`Make ${r.version} live?`, 'New applications use it from now on. Applications already created keep their version.', 'Make live', () => post(`/rulesets/${r.id}/approve`, { mode: 'LIVE' }))}>Make live</Button>}
                    {((r.status === 'DRAFT' && mine) || (['PENDING_APPROVAL', 'SHADOW'].includes(r.status) && !mine)) && <Button variant="danger" onClick={() => act(`Reject ${r.version}?`, 'It can no longer be published.', 'Reject', () => post(`/rulesets/${r.id}/reject`))}>Reject</Button>}
                    {mine && ['PENDING_APPROVAL', 'SHADOW'].includes(r.status) && <span className="muted">You drafted this; another credit-risk user must approve it.</span>}
                    {!mine && r.status === 'SHADOW' && r.approvedBy?.id === me?.id && <span className="muted">You approved the shadow run; a different credit-risk user must make it live.</span>}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
        <div className="grid min-w-0 gap-4">
          <Card title="Draft a change">
            <form onSubmit={draft} noValidate>
              {FIELDS.map(({ k, label, hint }) => (
                <div key={k} className="f"><label htmlFor={`f-${k}`}>{label}<Required /></label>
                  <input id={`f-${k}`} inputMode="numeric" className={inputCls} value={form[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} required aria-required aria-describedby={hint ? `f-${k}-h` : undefined} />
                  {hint && <p id={`f-${k}-h`} className="h">{hint}</p>}</div>
              ))}
              <div className="f"><label htmlFor="f-notes">Why</label><textarea id="f-notes" rows={2} maxLength={1000} className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
              <Button type="submit" variant="primary">Create draft</Button>
            </form>
          </Card>
          <Card title="Configuration history">
            {events.length === 0 ? <Empty title="No configuration changes yet." /> : (
              <ol className="hist">{events.map((e) => <li key={e.id}><b>{e.action.replace(/_/g, ' ').toLowerCase()}</b> {typeof e.payload.version === 'string' && <span className="mono">{e.payload.version}</span>}<small>{e.actorLabel} · {new Date(e.createdAt).toLocaleString()}</small></li>)}</ol>
            )}
          </Card>
        </div>
      </div>
      <ConfirmDialog open={!!pending} title={pending?.title ?? ''} body={pending?.body} confirmLabel={pending?.label ?? ''} busy={busy} onConfirm={runPending} onCancel={() => setPending(null)} />
    </Shell>
  );
}
