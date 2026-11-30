'use client';
import { useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Card } from '@/components/ui';
import { api } from '@/lib/api';
import { getUser } from '@/lib/session';
import { CORE_SIM_PROVIDERS } from '@/lib/sim-providers';
import { COLLECTIONS_SIM_PROVIDERS } from '@/lib/modules/collections';
import { HOME_LOAN_SIM_PROVIDERS } from '@/lib/modules/home-loan';
import { INTAKE_SIM_PROVIDERS } from '@/lib/modules/intake';

type Mode = 'ok' | 'outage' | 'timeout';
const PROVIDERS = [...CORE_SIM_PROVIDERS, ...INTAKE_SIM_PROVIDERS, ...HOME_LOAN_SIM_PROVIDERS, ...COLLECTIONS_SIM_PROVIDERS];

export default function Simulation() {
  const [modes, setModes] = useState<Record<string, Mode> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canChange = typeof window !== 'undefined' && getUser()?.role === 'LOAN_OPERATIONS';
  useEffect(() => { api<Record<string, Mode>>('/simulation').then(setModes).catch((e) => setError(e.message)); }, []);

  async function set(provider: string, mode: Mode) {
    try { setModes(await api('/simulation', { method: 'PUT', body: JSON.stringify({ provider, mode }) })); setError(null); } catch (e) { setError((e as Error).message); }
  }

  return (
    <Shell>
      <p className="text-xs font-bold uppercase tracking-widest text-amber-700">Demo controls</p>
      <h1 className="mb-1 text-2xl font-extrabold text-ink-800">Simulated services</h1>
      <p className="mb-4 max-w-2xl text-sm">Only loan operations users can change these switches. Every external provider in this MVP is a simulation behind its own interface. Use these switches to show failure handling. They affect all users of this server and reset on restart.</p>
      {!canChange && <div className="mb-3 max-w-3xl"><Alert tone="info">Read-only: sign in as a loan operations user to change these switches.</Alert></div>}
      {error && <Alert>{error}</Alert>}
      <div className="grid max-w-3xl gap-3">
        {modes && PROVIDERS.map((p) => (
          <Card key={p.key} title={p.name} aside={<span className={`rounded px-2 text-xs font-bold ${modes[p.key] === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{modes[p.key]}</span>}>
            <p className="mb-2 text-sm">{p.note}</p>
            <div className="flex gap-2" role="radiogroup" aria-label={`${p.name} mode`}>
              {(['ok', 'outage', 'timeout'] as const).map((m) => (
                <button key={m} role="radio" aria-checked={modes[p.key] === m} disabled={!canChange} onClick={() => set(p.key, m)}
                  className={`rounded-lg border px-3 py-1.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-60 ${modes[p.key] === m ? 'border-ink-800 bg-ink-800 text-white' : 'border-slate-300 bg-white'}`}>{m}</button>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </Shell>
  );
}
