'use client';
import { useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Alert, Button, Card, PageHeader, Pill } from '@/components/ui';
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
      <PageHeader eyebrow="Demo" title="Simulated services"
        description="Only loan operations users can change these switches. Every external provider in this MVP is a simulation behind its own interface. Use these switches to show failure handling. They affect all users of this server and reset on restart." />
      {!canChange && <div className="mb-3 max-w-3xl"><Alert tone="info">Read-only: sign in as a loan operations user to change these switches.</Alert></div>}
      {error && <div className="mb-3 max-w-3xl"><Alert>{error}</Alert></div>}
      <div className="grid max-w-3xl gap-3">
        {!modes && !error && <p className="muted">Loading…</p>}
        {modes && PROVIDERS.map((p) => (
          <Card key={p.key} title={p.name} aside={<Pill tone={modes[p.key] === 'ok' ? 'ok' : 'bad'}>{modes[p.key]}</Pill>}>
            <p className="muted" style={{ margin: '0 0 10px' }}>{p.note}</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={`${p.name} mode`}>
              {(['ok', 'outage', 'timeout'] as const).map((m) => (
                <Button key={m} type="button" size="sm" variant={modes[p.key] === m ? 'primary' : 'default'} role="radio" aria-checked={modes[p.key] === m} disabled={!canChange} onClick={() => set(p.key, m)}>{m}</Button>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </Shell>
  );
}
