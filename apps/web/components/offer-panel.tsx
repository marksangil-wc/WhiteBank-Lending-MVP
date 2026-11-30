'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { peso } from '@/lib/money';
import type { SessionUser } from '@/lib/session';
import type { Application, Disclosure, OfferView } from '@/lib/types';
import { Alert, Button, Card, ConfirmDialog } from './ui';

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
    <Card title={view.signed ? 'Signed offer' : 'Offer and disclosure'} aside={<span className="rounded bg-amber-100 px-1.5 text-xs font-bold text-amber-900">E-signature SIMULATED</span>}>
      <div className="grid gap-3">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm sm:grid-cols-4">
          <dt>Amount financed</dt><dd className="text-ink-800">{peso(d.principalCentavos)}</dd>
          <dt>Term</dt><dd className="text-ink-800">{d.tenorMonths} months</dd>
          <dt>Monthly payment</dt><dd className="text-ink-800">{peso(d.instalmentCentavos)}</dd>
          <dt>Nominal rate</dt><dd className="text-ink-800">{(d.annualRateBps / 100).toFixed(2)}% p.a.</dd>
          <dt>Effective rate</dt><dd className="text-ink-800">{(d.effectiveAnnualRateBps / 100).toFixed(2)}% p.a.</dd>
          <dt>Total interest</dt><dd className="text-ink-800">{peso(d.totalInterestCentavos)}</dd>
          <dt>Total amount payable</dt><dd className="font-bold text-ink-800">{peso(d.totalRepayableCentavos)}</dd>
          <dt>Disclosure</dt><dd className="font-mono text-xs text-ink-800">{d.disclosureVersion}</dd>
        </dl>
        {view.signed && (
          <p className="text-sm">Signed by {a.applicant.fullName} on {new Date(view.offer.signedAt).toLocaleString()} · envelope <span className="font-mono text-xs">{view.offer.envelopeId}</span> · sent by {view.offer.sentBy.name}</p>
        )}
        {canSend && <div><Button variant="primary" onClick={() => setConfirming(true)}>Send for e-signature</Button></div>}
        {!view.signed && user.role !== 'LOAN_OFFICER' && <p className="text-xs">Waiting for the loan officer to send the offer to the borrower.</p>}
      </div>
      <ConfirmDialog open={confirming} title="Send offer for e-signature?" confirmLabel="Send" busy={busy} onCancel={() => setConfirming(false)} onConfirm={send}
        body={<>The borrower receives this disclosure and signs it (simulated: signed at once). The signature is bound to these exact terms: <b>{peso(d.principalCentavos)}</b> over <b>{d.tenorMonths} months</b>, <b>{peso(d.instalmentCentavos)}</b> a month.</>} />
    </Card>
  );
}
