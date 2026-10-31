import { useEffect, useRef, useState } from 'react';

type Readiness = { mode: string; enabled: boolean; canStart: boolean; reasons: string[]; error?: string;
  progress?: { phase: string; completed: number; total: number } | null };
const progressLabels: Record<string, string> = { copying: 'Copying history', checking: 'Checking the copied history', ready: 'History copied and checked' };

export function TrialControl({ endpoint, onEnabled }: { endpoint: string; onEnabled: (enabled: boolean | null) => void }) {
  const [status, setStatus] = useState<Readiness | null>(null);
  const [pending, setPending] = useState<'starting' | 'returning' | null>(null);
  const [refusal, setRefusal] = useState('');
  const busy = useRef(false);
  const generation = useRef(0);
  async function read(action?: 'on' | 'off') {
    const response = await fetch(`${endpoint}/switch`, { credentials: 'same-origin', cache: 'no-store',
      ...(action ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action }) } : {}) });
    if (response.status === 401) throw Error('Sign in again before changing the trial.');
    const data: Readiness = await response.json();
    if (!response.ok) throw Error([...new Set([data.error, ...(data.reasons || [])].filter(Boolean))].join(' ') || 'The change was not confirmed. Check again before trying.');
    return data;
  }
  useEffect(() => {
    let alive = true; let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const observed = generation.current;
      try {
        const data = await read();
        if (alive && observed === generation.current) { setStatus(data); onEnabled(busy.current ? null : data.mode === 'off' ? false : data.enabled ? true : null); }
      } catch (error) { if (alive && observed === generation.current) { setStatus(null); setRefusal((error as Error).message); onEnabled(null); } }
      finally { if (alive) timer = setTimeout(poll, 1000); }
    }
    void poll(); return () => { alive = false; clearTimeout(timer); };
  }, [endpoint, onEnabled]);
  async function change(action: 'on' | 'off') {
    if (busy.current) return;
    busy.current = true; generation.current++; setPending(action === 'on' ? 'starting' : 'returning'); setRefusal(''); onEnabled(null);
    try { const data = await read(action); setStatus(data); onEnabled(data.mode === 'off' ? false : data.enabled ? true : null); }
    catch (error) {
      setRefusal((error as Error).message);
      // A lost response must never replay a switch. Read its durable state only.
      try { const data = await read(); setStatus(data); onEnabled(data.mode === 'off' ? false : data.enabled ? true : null); } catch { setStatus(null); onEnabled(null); }
    } finally { generation.current++; busy.current = false; setPending(null); }
  }
  const returning = !!status && status.mode !== 'off';
  const progressLabel = status?.progress && (progressLabels[status.progress.phase] || status.progress.phase);
  const state = pending || (refusal || status?.reasons.length ? 'refused' : status?.enabled ? 'on' : 'off');
  return <section className="trial-control" aria-label="Trial control" data-state={state} aria-busy={!!pending}>
    <div role="status" aria-live="polite"><strong>{pending === 'starting' ? 'Starting…' : pending === 'returning' ? 'Returning…' : refusal ? 'Change refused' : status?.enabled ? 'Trial on' : status?.mode === 'off' ? 'Trial off' : status ? 'Return needed' : 'Checking the trial…'}</strong>
      {refusal && <p role="alert">{refusal}</p>}
      {status?.progress && <p>{progressLabel}: {status.progress.completed} of {status.progress.total}</p>}
      {status?.reasons.map(reason => <p key={reason}>{reason}</p>)}
      {!pending && status?.mode === 'off' && !status.canStart && !status.reasons.length && <p>The old chat could not be confirmed ready. Checking again shortly.</p>}
      {!pending && status?.canStart && <p>The old chat is idle and its helpers are closed. Starting takes a fresh, verified copy of its history. Your terminals stay open.</p>}
      {status?.enabled && <p>This chat is handling the trial. Returning keeps the trial history saved separately.</p>}
    </div>
    <button className="trial-toggle" disabled={!!pending || !status || (!returning && !status.canStart)} onClick={() => void change(returning ? 'off' : 'on')}>
      {pending === 'starting' ? 'Starting…' : pending === 'returning' ? 'Returning…' : returning ? 'Back to the old chat' : 'Start trial on this chat'}
    </button>
  </section>;
}
