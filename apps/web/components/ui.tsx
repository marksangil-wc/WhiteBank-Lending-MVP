'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Status } from '@/lib/types';

const STATUS_STYLE: Record<Status, string> = {
  DRAFT: 'bg-slate-100 text-slate-700', SUBMITTED: 'bg-slate-100 text-slate-700',
  AUTO_APPROVED: 'bg-emerald-50 text-emerald-800', APPROVED: 'bg-emerald-50 text-emerald-800',
  REFERRED: 'bg-amber-50 text-amber-800', INFO_REQUESTED: 'bg-amber-50 text-amber-800', RECOMMENDED: 'bg-blue-50 text-blue-800', ESCALATED: 'bg-amber-50 text-amber-800',
  AUTO_DECLINED: 'bg-red-50 text-red-800', DECLINED: 'bg-red-50 text-red-800', WITHDRAWN: 'bg-slate-100 text-slate-500',
  OFFER_ACCEPTED: 'bg-emerald-50 text-emerald-800', COMMITTEE_REVIEW: 'bg-blue-50 text-blue-800', BOOKING_PENDING: 'bg-blue-50 text-blue-800', BOOKED: 'bg-indigo-50 text-indigo-800', DISBURSED: 'bg-emerald-100 text-emerald-900',
};
export const STATUS_LABEL: Record<Status, string> = {
  DRAFT: 'Draft', SUBMITTED: 'Deciding', AUTO_APPROVED: 'Auto-approved', APPROVED: 'Approved', REFERRED: 'Referred', INFO_REQUESTED: 'Waiting for documents',
  RECOMMENDED: 'Awaiting approver', ESCALATED: 'Escalated', AUTO_DECLINED: 'Auto-declined', DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn', OFFER_ACCEPTED: 'Offer signed', COMMITTEE_REVIEW: 'With credit committee', BOOKING_PENDING: 'Booking pending', BOOKED: 'Booked', DISBURSED: 'Disbursed',
};

export function StatusPill({ status }: { status: Status }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>;
}

export function Card({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-extrabold text-ink-800">{title}</h2>{aside}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Button({ variant = 'default', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'danger' }) {
  const v = { default: 'border-slate-300 bg-white text-ink-800 hover:bg-slate-50', primary: 'border-ink-800 bg-ink-800 text-white hover:bg-ink-900', danger: 'border-red-200 bg-white text-red-700 hover:bg-red-50' }[variant];
  return <button {...p} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50 ${v} ${p.className ?? ''}`} />;
}

export function Required() {
  return <> <span className="text-red-500" aria-hidden>*</span></>;
}

export function Alert({ tone = 'error', children }: { tone?: 'error' | 'info' | 'ok' | 'warn'; children: ReactNode }) {
  const t = { error: 'border-red-200 bg-red-50 text-red-800', info: 'border-blue-200 bg-blue-50 text-blue-800', ok: 'border-emerald-200 bg-emerald-50 text-emerald-800', warn: 'border-amber-200 bg-amber-50 text-amber-900' }[tone];
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-sm ${t}`}>{children}</div>;
}

/** Confirmation for consequential actions. */
export function ConfirmDialog({ open, title, body, confirmLabel, onConfirm, onCancel, busy }: {
  open: boolean; title: string; body: ReactNode; confirmLabel: string; onConfirm: () => void; onCancel: () => void; busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} onCancel={onCancel} className="m-auto w-[min(440px,calc(100vw-32px))] rounded-xl p-0 backdrop:bg-black/40">
      <div className="p-5">
        <h3 className="text-lg font-extrabold text-ink-800">{title}</h3>
        <div className="mt-2 text-sm">{body}</div>
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={onConfirm} disabled={busy}>{busy ? 'Working…' : confirmLabel}</Button>
        </div>
      </div>
    </dialog>
  );
}

export function SlaChip({ sla }: { sla: { breached: boolean; warn: boolean; label: string } | null }) {
  if (!sla) return null;
  const c = sla.breached ? 'bg-red-50 text-red-700' : sla.warn ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700';
  return <span className={`rounded-full px-2 py-0.5 font-mono text-xs font-bold ${c}`} title="Review SLA: 24 hours from referral">{sla.label}</span>;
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

export const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-200';
