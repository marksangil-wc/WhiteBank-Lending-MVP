'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Button, Card, Empty, Kpi, PageHeader, Pill, Required } from '@/components/ui';
import { api } from '@/lib/api';
import { peso } from '@/lib/money';
import { MAX_CSV_BYTES, type IntakeBatch, type IntakeBatchDetail, type IntakeRowStatus } from '@/lib/modules/intake';

const ROW_STYLE: Record<IntakeRowStatus, { label: string; tone: 'ok' | 'warn' | 'bad' }> = {
  CREATED: { label: 'Draft created', tone: 'ok' },
  DUPLICATE: { label: 'Duplicate', tone: 'warn' },
  INVALID: { label: 'Invalid', tone: 'bad' },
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
      <PageHeader eyebrow="Applications" title="Email and file intake"
        description="Upload applications received by email or file. Each valid row becomes a Personal Loan draft; record the borrower’s consent on the draft before submitting it." />
      {history && (
        <div className="grid g4 mb-4 gap-3">
          <Kpi label="Batches" value={history.length} />
          <Kpi label="Drafts created" value={history.reduce((a, b) => a + b.createdCount, 0)} />
          <Kpi label="Duplicates" value={history.reduce((a, b) => a + b.duplicateCount, 0)} />
          <Kpi label="Invalid rows" value={history.reduce((a, b) => a + b.invalidCount, 0)} />
        </div>
      )}
      <div className="grid gap-4">
        <Card title="Upload a file">
          <form onSubmit={upload} noValidate>
            <div className="f">
              <label htmlFor="intake-file">CSV file<Required /></label>
              <input id="intake-file" type="file" accept=".csv,text/csv" required aria-required="true" aria-describedby="intake-file-h" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              <p id="intake-file-h" className="h">Columns: full_name, date_of_birth (YYYY-MM-DD), amount (pesos), tenor_months, purpose. Up to 200 rows, 64 KB.</p>
            </div>
            {error && <div className="mb-3"><Alert>{error}</Alert></div>}
            <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Uploading…' : 'Upload and create drafts'}</Button>
          </form>
        </Card>

        {current && (
          <Card flush title={`Results — ${current.batch.filename}`} aside={<span className="muted">{current.batch.createdCount} created · {current.batch.duplicateCount} duplicate · {current.batch.invalidCount} invalid</span>}>
            <div style={{ overflowX: 'auto' }}>
              <table className="t">
                <thead>
                  <tr><th>Row</th><th>Applicant</th><th className="r">Amount</th><th>Tenor</th><th>Result</th><th>Details</th></tr>
                </thead>
                <tbody>
                  {current.rows.map((r) => (
                    <tr key={r.id} style={{ verticalAlign: 'top' }}>
                      <td className="mono">{r.rowNumber}</td>
                      <td className="strong">{r.parsed?.fullName || '—'}<div className="muted">{r.parsed?.dateOfBirth}</div></td>
                      <td className="r mono">{r.parsed?.amountCentavos ? peso(r.parsed.amountCentavos) : '—'}</td>
                      <td>{r.parsed?.tenorMonths ? `${r.parsed.tenorMonths} mo` : '—'}</td>
                      <td><Pill tone={ROW_STYLE[r.status].tone}>{ROW_STYLE[r.status].label}</Pill></td>
                      <td>
                        {r.applicationId && <Link className="mono" href={`/applications/${r.applicationId}`}>{r.applicationReference}</Link>}
                        {r.errors.length > 0 && <ul className="list-disc pl-4 muted">{r.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        <Card title="Batch history" flush>
          {!history && <p className="muted p-4">Loading…</p>}
          {history?.length === 0 && <Empty title="No files uploaded yet." />}
          {history && history.length > 0 && (
            <div style={{ overflowX: 'auto' }}>
              <table className="t">
                <thead><tr><th>File</th><th className="r">Rows</th><th>Result</th><th>Uploaded by</th><th>When</th></tr></thead>
                <tbody>
                  {history.map((b) => (
                    <tr key={b.id}>
                      <td><Button variant="ghost" size="sm" type="button" onClick={() => open(b.id)} aria-label={`Show results for ${b.filename}`}>{b.filename}</Button></td>
                      <td className="r mono">{b.totalRows}</td>
                      <td className="muted">{b.createdCount} created, {b.duplicateCount} duplicate, {b.invalidCount} invalid</td>
                      <td>{b.uploadedBy.name}</td>
                      <td className="muted">{new Date(b.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </Shell>
  );
}
