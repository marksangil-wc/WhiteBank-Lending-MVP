'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Card, SlaChip, StatusPill } from '@/components/ui';
import { ActionPanel } from '@/components/action-panel';
import { BookingPanel } from '@/components/booking-panel';
import { DecisionCard } from '@/components/decision-card';
import { OfferPanel } from '@/components/offer-panel';
import { api } from '@/lib/api';
import { peso } from '@/lib/money';
import { getUser } from '@/lib/session';
import { slaState, type CaseDetail, type Status } from '@/lib/types';
import { InfoCard, EscalationCard } from '@/components/case-extras';
import { HomeLoanCards } from '@/components/home-loan-panel';

const STAGES: Array<{ label: string; statuses: Status[] }> = [
  { label: 'Application', statuses: ['DRAFT'] },
  { label: 'Decision', statuses: ['SUBMITTED', 'AUTO_APPROVED', 'AUTO_DECLINED', 'REFERRED'] },
  { label: 'Review', statuses: ['INFO_REQUESTED', 'RECOMMENDED', 'ESCALATED', 'COMMITTEE_REVIEW'] },
  { label: 'Approved', statuses: ['APPROVED', 'DECLINED'] },
  { label: 'Offer', statuses: ['OFFER_ACCEPTED'] },
  { label: 'Booking', statuses: ['BOOKING_PENDING', 'BOOKED'] },
  { label: 'Disbursed', statuses: ['DISBURSED'] },
];

const BANNER: Partial<Record<Status, { tone: 'ok' | 'warn' | 'error' | 'info'; text: string }>> = {
  DRAFT: { tone: 'info', text: 'Draft — not yet submitted for a decision.' },
  AUTO_APPROVED: { tone: 'ok', text: 'Approved automatically. The loan officer sends the offer to the borrower for e-signature.' },
  AUTO_DECLINED: { tone: 'error', text: 'Declined automatically. See the reason codes below.' },
  REFERRED: { tone: 'warn', text: 'Referred for manual review. A loan officer must recommend a decision.' },
  INFO_REQUESTED: { tone: 'warn', text: 'Waiting for the borrower’s documents. Record them when they arrive; review continues after the analysis.' },
  RECOMMENDED: { tone: 'info', text: 'Recommendation made. Waiting for an approver within authority.' },
  ESCALATED: { tone: 'warn', text: 'Escalated: above the first approver’s authority. Waiting for a higher approver.' },
  COMMITTEE_REVIEW: { tone: 'warn', text: 'With the credit committee: above every individual approver’s authority. Decided by majority once the quorum has voted.' },
  APPROVED: { tone: 'ok', text: 'Approved by an approver. The loan officer sends the offer to the borrower for e-signature.' },
  OFFER_ACCEPTED: { tone: 'ok', text: 'The borrower signed the offer (simulated e-signature). Ready for loan operations to book.' },
  DECLINED: { tone: 'error', text: 'Declined by an approver.' },
  BOOKING_PENDING: { tone: 'info', text: 'Booking prepared. A second operations user must confirm it.' },
  BOOKED: { tone: 'ok', text: 'Booked in core banking (simulated). Ready to disburse.' },
  DISBURSED: { tone: 'ok', text: 'Funds disbursed (simulated). Case complete.' },
};

export default function CasePage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<CaseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  useEffect(() => { const e = new URLSearchParams(window.location.search).get('submitError'); if (e) setSubmitError(e); }, []);
  const user = typeof window !== 'undefined' ? getUser() : null;

  const load = useCallback(() => api<CaseDetail>(`/applications/${id}`)
    .then((d) => { setData(d); setError(null); })
    .catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  if (error && !data) return <Shell><Alert>{error}</Alert><p className="mt-3 text-sm"><Link className="underline" href="/queue">Back to queue</Link></p></Shell>;
  if (!data || !user) return <Shell><p className="text-sm">Loading…</p></Shell>;
  const { application: a, decisions, recommendations, approvals, activity, informationRequests, escalation } = data;
  const stageIdx = STAGES.findIndex((s) => s.statuses.includes(a.status));
  const banner = BANNER[a.status];
  const stopped = ['AUTO_DECLINED', 'DECLINED', 'WITHDRAWN'].includes(a.status);

  return (
    <Shell>
      <p className="mb-1 text-xs"><Link href="/queue" className="text-slate-500 hover:text-amber-700">Work queue</Link> / <span className="font-mono">{a.reference}</span></p>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-800">{a.applicant.fullName}</h1>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <span>Requested <b className="text-ink-800">{peso(a.amountCentavos)}</b></span>
            <span><b className="text-ink-800">{a.tenorMonths}</b> months</span>
            <span>{a.product.name} · {(a.product.annualRateBps / 100).toFixed(2)}% p.a.</span>
            <span>Purpose: {a.purpose}</span>
            <span>{{ BRANCH: 'Branch-assisted', STAFF: 'Staff-captured', INTAKE: 'Email or file intake' }[a.channel]} · {a.rulesetVersion}</span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1"><StatusPill status={a.status} /><SlaChip sla={slaState(a.referredAt, a.status)} /></div>
      </div>

      <ol className="my-4 flex gap-1 overflow-x-auto" aria-label="Progress">
        {STAGES.map((s, i) => (
          <li key={s.label} className={`min-w-[92px] flex-1 rounded-md px-2 py-1.5 text-xs font-bold ${i < stageIdx ? 'bg-indigo-50 text-indigo-800' : i === stageIdx ? (stopped ? 'bg-red-50 text-red-800' : 'bg-ink-800 text-white') : 'bg-slate-100 text-slate-400'}`} aria-current={i === stageIdx ? 'step' : undefined}>{s.label}</li>
        ))}
      </ol>
      {error && <div className="mb-3"><Alert>Could not refresh this case: {error}. <button className="font-bold underline" onClick={() => load()}>Try again</button></Alert></div>}
      {submitError && a.status === 'DRAFT' && <div className="mb-3"><Alert>The draft was saved, but submitting failed: {submitError}. Fix it here and submit again.</Alert></div>}
      {banner && <div className="mb-4"><Alert tone={banner.tone}>{banner.text}</Alert></div>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
        <div className="grid min-w-0 gap-4">
          {escalation && <EscalationCard escalation={escalation} user={user} onChange={load} />}
          {decisions[0] && <DecisionCard caseId={a.id} decision={decisions[0]} />}
          {informationRequests.length > 0 && <InfoCard requests={informationRequests} declaredIncome={a.applicant.monthlyIncomeCentavos} />}
          {a.product.secured && <HomeLoanCards app={a} user={user} recommendation={recommendations[0]} onChange={load} />}
          <OfferPanel app={a} user={user} onChange={load} />
          <BookingPanel key={activity.length} app={a} user={user} onChange={load} preparedById={[...activity].reverse().find((e) => e.action === 'BOOKING_PREPARED')?.actorId ?? null} />
          {(recommendations.length > 0 || approvals.length > 0) && (
            <Card title="Review">
              <ul className="space-y-3 text-sm">
                {recommendations.map((r) => (
                  <li key={r.id}>
                    <b className="text-ink-800">{r.preparedBy.name}</b> recommended <b>{r.action.replace('_', ' ').toLowerCase()}</b>
                    {r.action === 'COUNTER_OFFER' && <> of {peso(r.counterAmountCentavos)} over {r.counterTenorMonths} months</>}
                    {r.overrideReasonCode && <span className="ml-1 rounded bg-amber-50 px-1.5 text-xs font-bold text-amber-800">Override: {r.overrideReasonCode}</span>}
                    {r.note && <p className="mt-0.5 text-slate-500">“{r.note}”</p>}
                  </li>
                ))}
                {approvals.map((x) => (
                  <li key={x.id}><b className="text-ink-800">{x.decidedBy.name}</b> {x.decision.toLowerCase()} {x.decision === 'APPROVED' && <>{peso(x.approvedAmountCentavos)} over {x.approvedTenorMonths} months</>}</li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <div className="grid min-w-0 gap-4">
          <ActionPanel detail={data} user={user} onChange={load} />
          <Card title="Applicant">
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              <dt>Date of birth</dt><dd className="text-ink-800">{a.applicant.dateOfBirth}</dd>
              <dt>Monthly income</dt><dd className="text-ink-800">{peso(a.applicant.monthlyIncomeCentavos)}</dd>
              <dt>Employer</dt><dd className="text-ink-800">{a.applicant.employer}</dd>
              <dt>Employed</dt><dd className="text-ink-800">{a.applicant.employmentMonths} months</dd>
              <dt>Consent</dt><dd className="text-ink-800">{a.consentGivenAt ? `${a.consentVersion} · ${new Date(a.consentGivenAt).toLocaleString()}` : 'not recorded'}</dd>
            </dl>
          </Card>
          <Card title="Case history">
            <ol className="space-y-3 border-l-2 border-slate-200 pl-3 text-sm">
              {activity.map((e) => (
                <li key={e.id}>
                  <b className="text-ink-800">{e.action.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())}</b>
                  {e.toStatus && e.fromStatus !== e.toStatus && <span className="text-xs"> → {e.toStatus}</span>}
                  <div className="text-xs">{e.actorLabel} · {new Date(e.createdAt).toLocaleString()}</div>
                  {'mode' in e.payload && <div className="text-xs text-red-700">Provider {String(e.payload.provider)}: {String(e.payload.mode)}</div>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </Shell>
  );
}
