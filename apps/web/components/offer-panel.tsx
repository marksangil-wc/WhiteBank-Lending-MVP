'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { peso } from '@/lib/money';
import type { SessionUser } from '@/lib/session';
import type { Application, Disclosure, OfferView } from '@/lib/types';
import { Alert, Button, Card, ConfirmDialog } from './ui';
import { Kv, SimTag } from './case-extras';

const SHOWN = ['AUTO_APPROVED', 'APPROVED', 'OFFER_ACCEPTED', 'BOOKING_PENDING', 'BOOKED', 'DISBURSED'];

/** Offer disclosure and simulated e-signature (PRD F1 step 4). */
export function OfferPanel({ app: a, user, onChange }: { app: Application; user: SessionUser; onChange: () => void }) {
  const [view, setView] = useState<OfferView | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'warn'; text: string } | null>(null);

  const load = useCallback(() => {
    if (!SHOWN.includes(a.status)) return;
    api<OfferView>(`/applications/${a.id}/offer`).then(setView).catch((e) => setMsg({ tone: 'error', text: `Could not load the offer: ${(e as Error).message}` }));
  }, [a.id, a.status]);
  useEffect(() => { load(); }, [load]);
  if (!SHOWN.includes(a.status) || !view) return msg ? <Alert>{msg.text}</Alert> : null;

  const d: Disclosure = view.signed ? view.offer : view.disclosure;
  const canSend = !view.signed && user.role === 'LOAN_OFFICER';

  async function send() {
    setBusy(true); setMsg(null);
    try { await api(`/applications/${a.id}/offer/accept`, { method: 'POST' }); setConfirming(false); onChange(); }
    catch (e) {
      setConfirming(false);
      const err = e as ApiError;
      setMsg(err.status === 503 ? { tone: 'warn', text: 'The e-signature service did not confirm. Nothing is duplicated: press “Send for e-signature” again to retry.' } : { tone: 'error', text: err.message });
      onChange();
    } finally { setBusy(false); }
  }

  return (
    <Card title={view.signed ? 'Signed offer' : 'Offer and disclosure'} aside={<SimTag>E-signature SIMULATED</SimTag>}>
      <div className="grid gap-3">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <Kv rows={[
          ['Amount financed', peso(d.principalCentavos)],
          ['Term', `${d.tenorMonths} months`],
          ['Monthly payment', peso(d.instalmentCentavos)],
          ['Nominal rate', `${(d.annualRateBps / 100).toFixed(2)}% p.a.`],
          ['Effective rate', `${(d.effectiveAnnualRateBps / 100).toFixed(2)}% p.a.`],
          ['Total interest', peso(d.totalInterestCentavos)],
          ['Total amount payable', <b key="t">{peso(d.totalRepayableCentavos)}</b>],
          ['Disclosure', <span key="v" className="mono">{d.disclosureVersion}</span>],
        ]} />
        {view.signed && (
          <p className="muted text-sm">Signed by {a.applicant.fullName} on {new Date(view.offer.signedAt).toLocaleString()} · envelope <span className="mono">{view.offer.envelopeId}</span> · sent by {view.offer.sentBy.name}</p>
        )}
        {canSend && <div><Button variant="primary" onClick={() => setConfirming(true)}>Send for e-signature</Button></div>}
        {!view.signed && user.role !== 'LOAN_OFFICER' && <p className="muted text-xs">Waiting for the loan officer to send the offer to the borrower.</p>}
      </div>
      <ConfirmDialog open={confirming} title="Send offer for e-signature?" confirmLabel="Send" busy={busy} onCancel={() => setConfirming(false)} onConfirm={send}
        body={<>The borrower receives this disclosure and signs it (simulated: signed at once). The signature is bound to these exact terms: <b>{peso(d.principalCentavos)}</b> over <b>{d.tenorMonths} months</b>, <b>{peso(d.instalmentCentavos)}</b> a month.</>} />
    </Card>
  );
}
