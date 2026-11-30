'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Button, Card, inputCls, Required } from '@/components/ui';
import { api } from '@/lib/api';
import { peso, pesosToCentavos } from '@/lib/money';
import type { Applicant, Application, Product } from '@/lib/types';
import { validateForm } from '@/lib/validate-application';

export default function NewApplication() {
  const router = useRouter();
  const [applicants, setApplicants] = useState<Applicant[]>([]);
  const [product, setProduct] = useState<Product>();
  const [f, setF] = useState({ applicantId: '', amount: '', tenor: '', purpose: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Applicant[]>('/applicants').then(setApplicants).catch((e) => setServerError(e.message));
    api<Product[]>('/products').then((p) => setProduct(p[0])).catch((e) => setServerError(e.message));
  }, []);

  async function save(submit: boolean) {
    const e = validateForm(f, product);
    setErrors(e);
    if (Object.keys(e).length || !product) return;
    setBusy(true); setServerError(null);
    try {
      const app = await api<Application>('/applications', { method: 'POST', body: JSON.stringify({
        applicantId: f.applicantId, productId: product.id, amountCentavos: pesosToCentavos(f.amount), tenorMonths: Number(f.tenor), purpose: f.purpose,
      }) });
      if (submit) await api(`/applications/${app.id}/submit`, { method: 'POST' });
      router.push(`/applications/${app.id}`);
    } catch (err) { setServerError((err as Error).message); setBusy(false); }
  }

  const field = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value }), 'aria-invalid': !!errors[k], 'aria-describedby': errors[k] ? `${k}-err` : undefined, required: true });
  const err = (k: string) => errors[k] && <p id={`${k}-err`} className="mt-1 text-xs text-red-700">{errors[k]}</p>;

  return (
    <Shell>
      <p className="text-xs font-bold uppercase tracking-widest text-amber-700">Loan officer</p>
      <h1 className="mb-4 text-2xl font-extrabold text-ink-800">New application</h1>
      <div className="grid max-w-3xl gap-4">
        {serverError && <Alert>{serverError}</Alert>}
        <Card title={product ? `${product.name} (${product.code})` : 'Loading product…'}
          aside={product && <span className="text-xs">{peso(product.minAmountCentavos)} – {peso(product.maxAmountCentavos)} · {product.minTenorMonths}–{product.maxTenorMonths} months · {(product.annualRateBps / 100).toFixed(2)}% p.a.</span>}>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(true); }} noValidate>
            <div className="sm:col-span-2">
              <label htmlFor="applicant" className="text-sm font-medium">Applicant<Required /></label>
              <select id="applicant" className={inputCls} {...field('applicantId')}>
                <option value="">Choose a seeded applicant…</option>
                {applicants.map((a) => <option key={a.id} value={a.id}>{a.fullName} · {a.employer} · income {peso(a.monthlyIncomeCentavos)}/mo</option>)}
              </select>{err('applicantId')}
            </div>
            <div>
              <label htmlFor="amount" className="text-sm font-medium">Amount (₱)<Required /></label>
              <input id="amount" inputMode="decimal" placeholder="150,000.00" className={inputCls} {...field('amount')} />{err('amount')}
            </div>
            <div>
              <label htmlFor="tenor" className="text-sm font-medium">Tenor (months)<Required /></label>
              <input id="tenor" inputMode="numeric" placeholder="24" className={inputCls} {...field('tenor')} />{err('tenor')}
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="purpose" className="text-sm font-medium">Purpose<Required /></label>
              <input id="purpose" maxLength={200} placeholder="Home repair" className={inputCls} {...field('purpose')} />{err('purpose')}
            </div>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Working…' : 'Save and submit for decision'}</Button>
              <Button type="button" onClick={() => save(false)} disabled={busy}>Save as draft</Button>
            </div>
          </form>
        </Card>
      </div>
    </Shell>
  );
}
