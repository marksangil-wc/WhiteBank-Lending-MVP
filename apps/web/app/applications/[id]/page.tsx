'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Card, Pill, SlaChip, StatusPill } from '@/components/ui';
import { ActionPanel } from '@/components/action-panel';
import { BookingPanel } from '@/components/booking-panel';
import { DecisionCard } from '@/components/decision-card';
import { OfferPanel } from '@/components/offer-panel';
import { api } from '@/lib/api';
import { peso } from '@/lib/money';
import { getUser } from '@/lib/session';
import { CHANNEL_LABEL, slaState, type CaseDetail, type Status } from '@/lib/types';
import { InfoCard, EscalationCard, IdentityCard, Kv } from '@/components/case-extras';
import { HomeLoanCards } from '@/components/home-loan-panel';

const STAGES: Array<{ label: string; statuses: Status[] }> = [
  { label: 'Draft', statuses: ['DRAFT'] },
  { label: 'Decision', statuses: ['SUBMITTED', 'AUTO_APPROVED', 'AUTO_DECLINED', 'REFERRED'] },
  { label: 'Review', statuses: ['INFO_REQUESTED', 'RECOMMENDED', 'ESCALATED', 'COMMITTEE_REVIEW'] },
  { label: 'Approval', statuses: ['APPROVED', 'DECLINED'] },
  { label: 'Offer', statuses: ['OFFER_ACCEPTED'] },
  { label: 'Booking', statuses: ['BOOKING_PENDING', 'BOOKED'] },
  { label: 'Disbursed', statuses: ['DISBURSED'] },
];
const stageOf = (s: string | null | undefined) => STAGES.findIndex((x) => (x.statuses as string[]).includes(s ?? ''));
const humanize = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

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

  if (error && !data) return <Shell><Alert>{error}</Alert><p className="crumb mt-3"><Link href="/queue">← Back to queue</Link></p></Shell>;
  if (!data || !user) return <Shell><p className="muted" role="status">Loading…</p></Shell>;
  const { application: a, decisions, recommendations, approvals, activity, informationRequests, escalation } = data;
  const banner = BANNER[a.status];
  const stopped = ['AUTO_DECLINED', 'DECLINED', 'WITHDRAWN'].includes(a.status);
  // A withdrawn case stops at the stage it was withdrawn from.
  const stageIdx = a.status === 'WITHDRAWN'
    ? Math.max(0, stageOf([...activity].reverse().find((e) => e.toStatus === 'WITHDRAWN')?.fromStatus))
    : stageOf(a.status);
  const pct = (bps: number) => `${(bps / 100).toFixed(2)}%`;

  return (
    <Shell>
      <nav className="crumb" aria-label="Breadcrumb"><Link href="/queue">Work queue</Link> / <span className="mono" aria-current="page">{a.reference}</span></nav>
      <header className="casehd">
        <div>
          <h1>{a.applicant.fullName}</h1>
          <div className="facts">
            <span>Requested <b>{peso(a.amountCentavos)}</b></span>
            <span><b>{a.tenorMonths}</b> months</span>
            <span>{a.product.name} · {pct(a.product.annualRateBps)} p.a.</span>
            <span>Purpose: {a.purpose}</span>
            <span>{CHANNEL_LABEL[a.channel]} · <span className="mono">{a.rulesetVersion}</span></span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end"><StatusPill status={a.status} /><SlaChip sla={slaState(a.referredAt, a.status)} /></div>
      </header>

      <div className="stages" role="list" aria-label="Case progress">
        {STAGES.map((s, i) => {
          const cls = i < stageIdx ? 'done' : i === stageIdx ? (stopped ? 'stop' : 'cur') : '';
          const sr = cls === 'done' ? ' (completed)' : cls === 'cur' ? ' (current)' : cls === 'stop' ? ' (stopped here)' : '';
          return <span key={s.label} role="listitem" className={cls} aria-current={i === stageIdx ? 'step' : undefined}>{s.label}<span className="sr-only">{sr}</span></span>;
        })}
      </div>
      {error && <div className="mb-3"><Alert>Could not refresh this case: {error}. <button type="button" className="btn sm" onClick={() => load()}>Try again</button></Alert></div>}
      {submitError && a.status === 'DRAFT' && <div className="mb-3"><Alert>The draft was saved, but submitting failed: {submitError}. Fix it here and submit again.</Alert></div>}
      {banner && <div className="mb-4"><Alert tone={banner.tone}>{banner.text}</Alert></div>}

      <div className="split">
        <div className="stack">
          {escalation && <EscalationCard escalation={escalation} user={user} onChange={load} />}
          {decisions[0] && <DecisionCard caseId={a.id} decision={decisions[0]} />}
          {informationRequests.length > 0 && <InfoCard requests={informationRequests} declaredIncome={a.applicant.monthlyIncomeCentavos} />}
          {a.product.secured && <HomeLoanCards app={a} user={user} recommendation={recommendations[0]} onChange={load} />}
          {(recommendations.length > 0 || approvals.length > 0) && (
            <Card title="Review">
              <ul className="hist">
                {recommendations.map((r) => (
                  <li key={r.id}>
                    <b>{r.preparedBy.name}</b> recommended <b>{r.action.replace('_', ' ').toLowerCase()}</b>
                    {r.action === 'COUNTER_OFFER' && <> of {peso(r.counterAmountCentavos)} over {r.counterTenorMonths} months</>}
                    {r.overrideReasonCode && <> <Pill tone="warn">Override: {r.overrideReasonCode}</Pill></>}
                    {r.note && <small>“{r.note}”</small>}
                  </li>
                ))}
                {approvals.map((x) => (
                  <li key={x.id}><b>{x.decidedBy.name}</b> {x.decision.toLowerCase()} {x.decision === 'APPROVED' && <>{peso(x.approvedAmountCentavos)} over {x.approvedTenorMonths} months</>}</li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="Case history">
            <ol className="hist">
              {activity.map((e) => (
                <li key={e.id}>
                  <b>{humanize(e.action)}</b>
                  {e.toStatus && e.fromStatus !== e.toStatus && <span className="muted"> → {e.toStatus}</span>}
                  <small>{e.actorLabel} · <time dateTime={e.createdAt}>{new Date(e.createdAt).toLocaleString()}</time></small>
                  {'mode' in e.payload && <small><Pill tone="bad">Provider {String(e.payload.provider)}: {String(e.payload.mode)}</Pill></small>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="stack">
          <ActionPanel detail={data} user={user} onChange={load} />
          <OfferPanel app={a} user={user} onChange={load} />
          <BookingPanel key={activity.length} app={a} user={user} onChange={load} preparedById={[...activity].reverse().find((e) => e.action === 'BOOKING_PREPARED')?.actorId ?? null} />
          {a.channel === 'MOBILE' && <IdentityCard applicationId={a.id} />}
          <Card title="Applicant">
            <Kv rows={[
              ['Date of birth', a.applicant.dateOfBirth],
              ['Monthly income', peso(a.applicant.monthlyIncomeCentavos)],
              ['Employer', a.applicant.employer],
              ['Employed', `${a.applicant.employmentMonths} months`],
              ['Consent', a.consentGivenAt ? `${a.consentVersion} · ${new Date(a.consentGivenAt).toLocaleString()}` : 'not recorded'],
            ]} />
          </Card>
        </div>
      </div>
    </Shell>
  );
}
