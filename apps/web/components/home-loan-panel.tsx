'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { peso } from '@/lib/money';
import type { SessionUser } from '@/lib/session';
import type { Application, Recommendation } from '@/lib/types';
import { Alert, Button, Card, inputCls, Pill, Required, useConfirm } from './ui';
import { Kv, SimTag } from './case-extras';

interface Collateral {
  id: string; type: 'CONDO_UNIT'; titleNumber: string; address: string; developerName: string; developerAccount: string;
  appraisedValueCentavos: string | null; appraisedAt: string | null; appraisalReference: string | null;
  lienRegistered: boolean; lienReference: string | null; insured: boolean; insurancePolicy: string | null;
}
interface CommitteeVote { id: string; member: { id: string; name: string }; vote: 'APPROVE' | 'DECLINE'; conditions: string | null; createdAt: string }
interface CommitteeReview { id: string; quorum: number; status: 'OPEN' | 'APPROVED' | 'DECLINED'; amountCentavos: string; tenorMonths: number; conditions: string | null; minutes: string | null; referredBy: { name: string }; decidedAt: string | null }

const LTV_CAP_BPS = 8000;
const pct = (bps: number) => `${(bps / 100).toFixed(1)}%`;

/** PRD F5: collateral, appraisal and LTV, lien and insurance, developer payout, and the credit committee. */
export function HomeLoanCards({ app, user, recommendation, onChange }: { app: Application; user: SessionUser; recommendation: Recommendation | undefined; onChange: () => void }) {
  return (
    <>
      <CollateralCard app={app} user={user} onChange={onChange} />
      <CommitteeCard app={app} user={user} recommendation={recommendation} onChange={onChange} />
    </>
  );
}

function useAction(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (path: string, body?: unknown) => {
    setBusy(true); setErr(null);
    try { await api(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }); onDone(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return { busy, err, setErr, run };
}

function CollateralCard({ app: a, user, onChange }: { app: Application; user: SessionUser; onChange: () => void }) {
  const [data, setData] = useState<{ collateral: Collateral | null; ltvBps: number | null } | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const load = useCallback(() => api<{ collateral: Collateral | null; ltvBps: number | null }>(`/applications/${a.id}/collateral`)
    .then((d) => { setData(d); setLoadErr(null); }).catch((e) => setLoadErr((e as Error).message)), [a.id]);
  useEffect(() => { load(); }, [load, a.status]);
  const done = () => { load(); onChange(); };
  const act = useAction(done);
  const confirm = useConfirm();

  const officer = user.role === 'LOAN_OFFICER' && ['DRAFT', 'REFERRED'].includes(a.status);
  const ops = user.role === 'LOAN_OPERATIONS' && a.status === 'OFFER_ACCEPTED';
  const c = data?.collateral ?? null;

  return (
    <Card title="Collateral and appraisal" aside={<SimTag>Appraisal and registry SIMULATED</SimTag>}>
      {confirm.dialog}
      {loadErr && <Alert>Could not load the collateral: {loadErr}</Alert>}
      {data && !c && (officer ? <RegisterForm caseId={a.id} onDone={done} /> : <p className="muted text-sm">No collateral registered yet.</p>)}
      {c && (
        <div className="grid gap-3 text-sm">
          <Kv rows={[
            ['Type', 'Condominium unit'],
            ['Title no.', <span key="t" className="mono">{c.titleNumber}</span>],
            ['Address', c.address],
            ['Appraised value', c.appraisedValueCentavos ? <>{peso(c.appraisedValueCentavos)} <span className="muted text-xs">({c.appraisalReference}, {c.appraisedAt && new Date(c.appraisedAt).toLocaleDateString()})</span></> : <Pill tone="warn">not appraised</Pill>],
            ['Loan-to-value', data?.ltvBps != null
              ? <><Pill tone={data.ltvBps > LTV_CAP_BPS ? 'warn' : 'ok'}>{pct(data.ltvBps)}</Pill> <span className="muted text-xs">of requested {peso(a.amountCentavos)} · cap {pct(LTV_CAP_BPS)}</span></>
              : '—'],
            ['Lien on title', c.lienRegistered ? <Pill tone="ok">Registered ({c.lienReference})</Pill> : <span className="muted">Not registered</span>],
            ['Property insurance', c.insured ? <Pill tone="ok">In place ({c.insurancePolicy})</Pill> : <span className="muted">Not recorded</span>],
            ['Payout to', <>{c.developerName} <span className="mono">{c.developerAccount}</span></>],
          ]} />
          {officer && <div><Button variant={c.appraisedValueCentavos ? 'default' : 'primary'} disabled={act.busy} onClick={() => act.run(`/applications/${a.id}/collateral/appraisal`)}>{act.busy ? 'Ordering…' : c.appraisedValueCentavos ? 'Re-order appraisal' : 'Order appraisal'}</Button></div>}
          {ops && (
            <div className="grid gap-3 sm:grid-cols-2">
              {!c.lienRegistered && <RegistryForm label="Lien registration no." placeholder="SIM-LRA-…" button="Record lien" onSubmit={(ref) => confirm.ask('Record the lien?', <p>Records lien <b>{ref}</b> on the title. It becomes part of the pre-booking checklist and can't be edited here.</p>, 'Record lien', () => act.run(`/applications/${a.id}/collateral/lien`, { reference: ref }))} busy={act.busy} id="lien" />}
              {!c.insured && <RegistryForm label="Insurance policy no." placeholder="SIM-INS-…" button="Record insurance" onSubmit={(ref) => confirm.ask('Record the insurance?', <p>Records policy <b>{ref}</b> for the property. It becomes part of the pre-booking checklist and can't be edited here.</p>, 'Record insurance', () => act.run(`/applications/${a.id}/collateral/insurance`, { reference: ref }))} busy={act.busy} id="ins" />}
            </div>
          )}
          {act.err && <Alert>{act.err}</Alert>}
        </div>
      )}
    </Card>
  );
}

function RegisterForm({ caseId, onDone }: { caseId: string; onDone: () => void }) {
  const [f, setF] = useState({ titleNumber: '', address: '', developerName: '', developerAccount: '' });
  const act = useAction(onDone);
  const fields: Array<{ k: keyof typeof f; label: string; placeholder: string }> = [
    { k: 'titleNumber', label: 'Title no. (CCT)', placeholder: 'CCT-SIM-0451' },
    { k: 'address', label: 'Property address', placeholder: 'Unit 12B, Skyline Residences, Makati' },
    { k: 'developerName', label: 'Developer (payee)', placeholder: 'SIM-DEV Skyline Residences' },
    { k: 'developerAccount', label: 'Developer account', placeholder: 'SIM-DEV-SKYLINE-001' },
  ];
  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const missing = fields.filter(({ k }) => !f[k].trim()).map(({ label }) => label);
    if (missing.length) return act.setErr(`Required: ${missing.join(', ')}`);
    act.run(`/applications/${caseId}/collateral`, { type: 'CONDO_UNIT', ...f });
  }
  return (
    <form onSubmit={submit} noValidate>
      <p className="muted mb-3 text-sm">Register the condominium unit securing this loan. Every home loan needs an appraisal before it is submitted.</p>
      {fields.map(({ k, label, placeholder }) => (
        <div key={k} className="f">
          <label htmlFor={`col-${k}`}>{label}<Required /></label>
          <input id={`col-${k}`} className={inputCls} placeholder={placeholder} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} required aria-required />
        </div>
      ))}
      {act.err && <div className="mb-3"><Alert>{act.err}</Alert></div>}
      <div><Button type="submit" variant="primary" disabled={act.busy}>{act.busy ? 'Saving…' : 'Register collateral'}</Button></div>
    </form>
  );
}

function RegistryForm({ id, label, placeholder, button, busy, onSubmit }: { id: string; label: string; placeholder: string; button: string; busy: boolean; onSubmit: (ref: string) => void }) {
  const [ref, setRef] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); if (!ref.trim()) return setErr(`${label} is required`); setErr(null); onSubmit(ref.trim()); }}>
      <div className="f">
        <label htmlFor={`reg-${id}`}>{label}<Required /></label>
        <input id={`reg-${id}`} className={inputCls} placeholder={placeholder} value={ref} onChange={(e) => setRef(e.target.value)} required aria-required aria-invalid={!!err} />
      </div>
      {err && <div className="mb-3"><Alert>{err}</Alert></div>}
      <div><Button type="submit" disabled={busy}>{button}</Button></div>
    </form>
  );
}

function CommitteeCard({ app: a, user, recommendation: rec, onChange }: { app: Application; user: SessionUser; recommendation: Recommendation | undefined; onChange: () => void }) {
  const [data, setData] = useState<{ review: CommitteeReview | null; votes: CommitteeVote[]; quorum: number } | null>(null);
  const load = useCallback(() => api<{ review: CommitteeReview | null; votes: CommitteeVote[]; quorum: number }>(`/applications/${a.id}/committee`).then(setData).catch(() => setData(null)), [a.id]);
  useEffect(() => { load(); }, [load, a.status]);
  const done = () => { load(); onChange(); };
  const act = useAction(done);
  const confirm = useConfirm();
  const [vote, setVote] = useState<'APPROVE' | 'DECLINE' | ''>('');
  const [conditions, setConditions] = useState('');

  const approver = user.role === 'APPROVER';
  const amount = rec?.action === 'COUNTER_OFFER' ? rec.counterAmountCentavos : a.amountCentavos;
  const canRefer = approver && ['RECOMMENDED', 'ESCALATED'].includes(a.status) && rec && rec.action !== 'DECLINE'
    && amount !== null && user.authorityLimitCentavos !== null && BigInt(amount) > BigInt(user.authorityLimitCentavos);
  const review = data?.review ?? null;
  if (!review && !canRefer) return null;
  const voted = data?.votes.some((v) => v.member.id === user.id);
  const canVote = approver && a.status === 'COMMITTEE_REVIEW' && !voted;

  return (
    <Card title="Credit committee">
      {confirm.dialog}
      <div className="grid gap-3 text-sm">
        {!review && canRefer && (
          <>
            <p>{peso(amount)} is above your authority. If it is above every individual approver&apos;s limit, the credit committee decides it (quorum of {data?.quorum ?? 3}, majority vote).</p>
            <div><Button variant="primary" disabled={act.busy} onClick={() => act.run(`/applications/${a.id}/committee/refer`)}>{act.busy ? 'Referring…' : 'Refer to credit committee'}</Button></div>
          </>
        )}
        {review && (
          <>
            <p>
              {peso(review.amountCentavos)} over {review.tenorMonths} months · referred by {review.referredBy.name} ·{' '}
              <Pill tone={review.status === 'APPROVED' ? 'ok' : review.status === 'DECLINED' ? 'bad' : 'warn'}>
                {review.status === 'OPEN' ? `${data!.votes.length} of ${review.quorum} votes` : review.status}
              </Pill>
            </p>
            <ul>
              {data!.votes.map((v) => (
                <li key={v.id} className="vote"><Pill tone={v.vote === 'APPROVE' ? 'ok' : 'bad'}>{v.vote}</Pill><span className="min-w-0 flex-1"><b className="strong">{v.member.name}</b>{v.conditions && <> — {v.conditions}</>}</span><span className="muted text-xs">{new Date(v.createdAt).toLocaleString()}</span></li>
              ))}
            </ul>
            {review.conditions && <Alert tone="info"><b>Conditions of approval</b><br />{review.conditions}</Alert>}
            {review.minutes && <details><summary className="strong cursor-pointer">Minutes</summary><pre className="mc mono mt-1 whitespace-pre-wrap" style={{ display: 'block' }}>{review.minutes}</pre></details>}
            {approver && voted && review.status === 'OPEN' && <Alert tone="info">You have voted. Waiting for the other members.</Alert>}
            {canVote && (
              <form noValidate onSubmit={(e) => { e.preventDefault(); if (!vote) return act.setErr('Choose approve or decline'); confirm.ask(`Cast a ${vote === 'APPROVE' ? 'approve' : 'decline'} vote?`, <p>Your vote is final and recorded in the committee minutes.{conditions.trim() && <> Conditions: “{conditions.trim()}”.</>}</p>, 'Cast vote', () => act.run(`/applications/${a.id}/committee/vote`, { vote, conditions: conditions.trim() || undefined })); }}>
                <fieldset className="mb-3" aria-required>
                  <legend className="strong text-sm">Your vote<Required /></legend>
                  <div className="flex gap-4">
                    {(['APPROVE', 'DECLINE'] as const).map((v) => (
                      <label key={v} className="flex items-center gap-1"><input type="radio" name="vote" value={v} checked={vote === v} onChange={() => setVote(v)} required aria-required /> {v === 'APPROVE' ? 'Approve' : 'Decline'}</label>
                    ))}
                  </div>
                </fieldset>
                <div className="f">
                  <label htmlFor="cm-cond">Conditions (optional)</label>
                  <textarea id="cm-cond" rows={2} maxLength={1000} className={inputCls} value={conditions} onChange={(e) => setConditions(e.target.value)} />
                </div>
                <div><Button type="submit" variant="primary" disabled={act.busy}>{act.busy ? 'Voting…' : 'Cast vote'}</Button></div>
              </form>
            )}
          </>
        )}
        {act.err && <Alert>{act.err}</Alert>}
      </div>
    </Card>
  );
}
