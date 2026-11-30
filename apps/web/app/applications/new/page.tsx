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
  const [products, setProducts] = useState<Product[]>([]);
  const [product, setProduct] = useState<Product>();
  const [f, setF] = useState({ applicantId: '', amount: '', tenor: '', purpose: '', consent: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Applicant[]>('/applicants').then(setApplicants).catch((e) => setServerError(e.message));
    api<Product[]>('/products').then((p) => { setProducts(p); setProduct(p.find((x) => x.code === 'PL-STD') ?? p[0]); }).catch((e) => setServerError(e.message));
  }, []);

  async function save(submit: boolean) {
    const e = validateForm(f, product);
    setErrors(e);
    if (Object.keys(e).length || !product) return;
    setBusy(true); setServerError(null);
    try {
      const app = await api<Application>('/applications', { method: 'POST', body: JSON.stringify({
        applicantId: f.applicantId, productId: product.id, amountCentavos: pesosToCentavos(f.amount), tenorMonths: Number(f.tenor), purpose: f.purpose, consent: f.consent,
      }) });
      if (submit) {
        try { await api(`/applications/${app.id}/submit`, { method: 'POST' }); }
        catch (err) {
          // The draft exists: open it (with the error) instead of letting a retry create a second application.
          router.push(`/applications/${app.id}?submitError=${encodeURIComponent((err as Error).message)}`);
          return;
        }
      }
      router.push(`/applications/${app.id}`);
    } catch (err) { setServerError((err as Error).message); setBusy(false); }
  }

  const field = (k: 'applicantId' | 'amount' | 'tenor' | 'purpose') => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value }), 'aria-invalid': !!errors[k], 'aria-describedby': errors[k] ? `${k}-err` : undefined, required: true });
  const err = (k: string) => errors[k] && <p id={`${k}-err`} className="mt-1 text-xs text-red-700">{errors[k]}</p>;

  return (
    <Shell>
      <p className="text-xs font-bold uppercase tracking-widest text-amber-700">New application</p>
      <p className="mb-2 text-sm">Branch-assisted: save as a draft, then scan the borrower’s payslip on the case before submitting.</p>
      <h1 className="mb-4 text-2xl font-extrabold text-ink-800">New application</h1>
      <div className="grid max-w-3xl gap-4">
        {serverError && <Alert>{serverError}</Alert>}
        <Card title={product ? `${product.name} (${product.code})` : 'Loading product…'}
          aside={product && <span className="text-xs">{peso(product.minAmountCentavos)} – {peso(product.maxAmountCentavos)} · {product.minTenorMonths}–{product.maxTenorMonths} months · {(product.annualRateBps / 100).toFixed(2)}% p.a.</span>}>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(true); }} noValidate>
            {products.length > 1 && (
              <div className="sm:col-span-2">
                <label htmlFor="product" className="text-sm font-medium">Product<Required /></label>
                <select id="product" className={inputCls} value={product?.id ?? ''} onChange={(e) => setProduct(products.find((x) => x.id === e.target.value))} required aria-required>
                  {products.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.code}){x.secured ? ' · secured' : ''}</option>)}
                </select>
                {product?.secured && <p className="mt-1 text-xs">Secured: save as a draft, register the collateral and order an appraisal on the case, then submit.</p>}
              </div>
            )}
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
            <div className="sm:col-span-2">
              <label htmlFor="consent" className="flex items-start gap-2 text-sm">
                <input id="consent" type="checkbox" className="mt-1" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} required aria-required aria-invalid={!!errors.consent} aria-describedby={errors.consent ? 'consent-err' : undefined} />
                <span>The borrower consents to credit bureau, sanctions and identity checks and to processing their data for this application (consent-v1)<Required /></span>
              </label>{err('consent')}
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
