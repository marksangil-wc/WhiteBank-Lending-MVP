'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Button, Card, Required } from '@/components/ui';
import { api } from '@/lib/api';
import { peso } from '@/lib/money';
import { MAX_CSV_BYTES, type IntakeBatch, type IntakeBatchDetail, type IntakeRowStatus } from '@/lib/modules/intake';

const ROW_STYLE: Record<IntakeRowStatus, { label: string; cls: string }> = {
  CREATED: { label: 'Draft created', cls: 'bg-emerald-50 text-emerald-800' },
  DUPLICATE: { label: 'Duplicate', cls: 'bg-amber-50 text-amber-800' },
  INVALID: { label: 'Invalid', cls: 'bg-red-50 text-red-800' },
};

export default function Intake() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<IntakeBatchDetail | null>(null);
  const [history, setHistory] = useState<IntakeBatch[] | null>(null);

  const loadHistory = useCallback(() => api<IntakeBatch[]>('/intake/batches').then(setHistory).catch((e) => setError(e.message)), []);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!file) { setError('Choose a CSV file to upload.'); return; }
    if (file.size > MAX_CSV_BYTES) { setError(`The file is larger than ${MAX_CSV_BYTES / 1024} KB.`); return; }
    setBusy(true);
    try {
      const csv = await file.text();
      setCurrent(await api<IntakeBatchDetail>('/intake/batches', { method: 'POST', body: JSON.stringify({ filename: file.name, csv }) }));
      loadHistory();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  const open = (id: string) => api<IntakeBatchDetail>(`/intake/batches/${id}`).then(setCurrent).catch((e) => setError(e.message));

  return (
    <Shell>
      <p className="text-xs font-bold uppercase tracking-widest text-amber-700">Intake</p>
      <h1 className="mb-1 text-2xl font-extrabold text-ink-800">Email and file intake</h1>
      <p className="mb-4 max-w-2xl text-sm">Upload applications received by email or file. Each valid row becomes a Personal Loan draft; record the borrower’s consent on the draft before submitting it.</p>
      <div className="grid gap-4">
        <Card title="Upload a file">
          <form className="grid gap-3" onSubmit={upload} noValidate>
            <label className="grid gap-1 text-sm font-bold text-ink-800">
              <span>CSV file<Required /></span>
              <input type="file" accept=".csv,text/csv" required aria-required="true" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm font-normal" />
            </label>
            <p className="text-xs">Columns: full_name, date_of_birth (YYYY-MM-DD), amount (pesos), tenor_months, purpose. Up to 200 rows, 64 KB.</p>
            {error && <Alert>{error}</Alert>}
            <div><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Uploading…' : 'Upload and create drafts'}</Button></div>
          </form>
        </Card>

        {current && (
          <Card title={`Results — ${current.batch.filename}`} aside={<span className="text-xs">{current.batch.createdCount} created · {current.batch.duplicateCount} duplicate · {current.batch.invalidCount} invalid</span>}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wider text-slate-500">
                  <tr><th className="px-2 py-1">Row</th><th className="px-2 py-1">Applicant</th><th className="px-2 py-1 text-right">Amount</th><th className="px-2 py-1">Tenor</th><th className="px-2 py-1">Result</th><th className="px-2 py-1">Details</th></tr>
                </thead>
                <tbody>
                  {current.rows.map((r) => (
                    <tr key={r.id} className="border-t border-slate-100 align-top">
                      <td className="px-2 py-1.5 tabular-nums">{r.rowNumber}</td>
                      <td className="px-2 py-1.5 font-semibold text-ink-800">{r.parsed?.fullName || '—'}<div className="text-xs font-normal">{r.parsed?.dateOfBirth}</div></td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{r.parsed?.amountCentavos ? peso(r.parsed.amountCentavos) : '—'}</td>
                      <td className="px-2 py-1.5">{r.parsed?.tenorMonths ? `${r.parsed.tenorMonths} mo` : '—'}</td>
                      <td className="px-2 py-1.5"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${ROW_STYLE[r.status].cls}`}>{ROW_STYLE[r.status].label}</span></td>
                      <td className="px-2 py-1.5">
                        {r.applicationId && <Link className="font-mono text-amber-700 hover:underline" href={`/applications/${r.applicationId}`}>{r.applicationReference}</Link>}
                        {r.errors.length > 0 && <ul className="list-disc pl-4 text-xs">{r.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        <Card title="Batch history">
          {!history && <p className="text-sm">Loading…</p>}
          {history?.length === 0 && <p className="text-sm">No files uploaded yet.</p>}
          {history && history.length > 0 && (
            <ul className="grid gap-1 text-sm">
              {history.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 py-1.5 first:border-0">
                  <button className="font-semibold text-amber-700 hover:underline" onClick={() => open(b.id)}>{b.filename}</button>
                  <span className="text-xs">{b.totalRows} rows: {b.createdCount} created, {b.duplicateCount} duplicate, {b.invalidCount} invalid · {b.uploadedBy.name} · {new Date(b.createdAt).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </Shell>
  );
}
