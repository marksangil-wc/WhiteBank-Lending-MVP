'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Status } from '@/lib/types';
import { Ico } from './icons';

type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'dark' | '';
const STATUS_TONE: Record<Status, Tone> = {
  DRAFT: '', SUBMITTED: '', AUTO_APPROVED: 'ok', APPROVED: 'ok', REFERRED: 'warn', INFO_REQUESTED: 'warn', RECOMMENDED: 'info', ESCALATED: 'warn',
  AUTO_DECLINED: 'bad', DECLINED: 'bad', WITHDRAWN: '', OFFER_ACCEPTED: 'ok', COMMITTEE_REVIEW: 'info', BOOKING_PENDING: 'info', BOOKED: 'dark', DISBURSED: 'ok',
};
export const STATUS_LABEL: Record<Status, string> = {
  DRAFT: 'Draft', SUBMITTED: 'Deciding', AUTO_APPROVED: 'Auto-approved', APPROVED: 'Approved', REFERRED: 'Referred', INFO_REQUESTED: 'Waiting for documents',
  RECOMMENDED: 'Awaiting approver', ESCALATED: 'Escalated', AUTO_DECLINED: 'Auto-declined', DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn', OFFER_ACCEPTED: 'Offer signed', COMMITTEE_REVIEW: 'With credit committee', BOOKING_PENDING: 'Booking pending', BOOKED: 'Booked', DISBURSED: 'Disbursed',
};

export function StatusPill({ status }: { status: Status }) {
  return <span className={`pill ${STATUS_TONE[status]}`}>{STATUS_LABEL[status]}</span>;
}

/** Generic prototype pill. */
export function Pill({ tone = '', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

export function Card({ title, aside, children, flush }: { title: ReactNode; aside?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <section className="card">
      <div className="hd"><h3>{title}</h3>{aside}</div>
      <div className={`bd ${flush ? 'np' : ''}`}>{children}</div>
    </section>
  );
}

/** Page header from the prototype: eyebrow, title, description and actions. */
export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="ph">
      <div>
        {eyebrow && <p className="eb">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="d">{description}</p>}
      </div>
      {actions && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{actions}</div>}
    </div>
  );
}

/** KPI tile. */
export function Kpi({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return <div className="card kpi"><p>{label}</p><b>{value}</b>{note && <small>{note}</small>}</div>;
}

/** Empty state. */
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><b>{title}</b>{children}</div>;
}

export function Button({ variant = 'default', size, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'accent' | 'danger' | 'ghost'; size?: 'sm' }) {
  const v = { default: '', primary: 'pri', accent: 'acc', danger: 'dan', ghost: 'ghost' }[variant];
  return <button {...p} className={`btn ${v} ${size ?? ''} ${p.className ?? ''}`} />;
}

export function Required() {
  return <> <span className="req" aria-hidden>*</span></>;
}

/** Inline notice, styled as the prototype's trigger strip. */
export function Alert({ tone = 'error', children }: { tone?: 'error' | 'info' | 'ok' | 'warn'; children: ReactNode }) {
  const t = { error: 'bad', info: 'info', ok: 'ok', warn: '' }[tone];
  const icon = { error: 'alert', info: 'info', ok: 'check', warn: 'alert' }[tone];
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`trig ${t}`} style={{ marginBottom: 0 }}><Ico name={icon} /><div>{children}</div></div>;
}

/** Confirmation for consequential actions. */
export function ConfirmDialog({ open, title, body, confirmLabel, onConfirm, onCancel, busy }: {
  open: boolean; title: string; body: ReactNode; confirmLabel: string; onConfirm: () => void; onCancel: () => void; busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} onCancel={onCancel} className="dlg" aria-labelledby="confirm-title">
      <div className="modal" style={{ width: '100%' }}>
        <div className="mh"><h3 id="confirm-title">{title}</h3></div>
        <div className="mb">{body}</div>
        <div className="mf">
          <Button onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={onConfirm} disabled={busy}>{busy ? 'Working…' : confirmLabel}</Button>
        </div>
      </div>
    </dialog>
  );
}

export function SlaChip({ sla }: { sla: { breached: boolean; warn: boolean; label: string } | null }) {
  if (!sla) return null;
  const c = sla.breached ? 'bad' : sla.warn ? 'warn' : 'ok';
  return <span className={`sla ${c}`} title="Review SLA: 24 hours from referral">{sla.label}</span>;
}

/**
 * Confirmation for consequential actions without per-page state: `ask(...)` opens the dialog and runs the
 * action only on confirm. Render `dialog` once in the component.
 */
export function useConfirm() {
  const [p, setP] = useState<{ title: string; body: ReactNode; label: string; run: () => unknown } | null>(null);
  const [busy, setBusy] = useState(false);
  const ask = (title: string, body: ReactNode, label: string, run: () => unknown) => setP({ title, body, label, run });
  const dialog = (
    <ConfirmDialog open={!!p} title={p?.title ?? ''} body={p?.body} confirmLabel={p?.label ?? ''} busy={busy} onCancel={() => setP(null)}
      onConfirm={async () => { if (!p) return; setBusy(true); try { await p.run(); } finally { setBusy(false); setP(null); } }} />
  );
  return { ask, dialog };
}

/** Text input, select and textarea styling from the prototype's form fields. */
export const inputCls = 'inp';
