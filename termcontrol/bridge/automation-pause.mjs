import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

/** Admission and registered-work drain, not authorization or universal quiescence.
 * Records contain operation references only, never queue words or terminal input.
 * An interrupted/unknown operation is retained, never reclaimed or replayed here.
 * 17 Nov rule: a retained operation refuses only a new operation with the same label and reference.
 * Only maintenance, draining or a storage failure refuses everything.
 */
// Labels of polls that only read state or write their own notes; an interrupted one is safe to forget.
// 7 Nov: 'bot-events' and 'held-delivery' (and every tick made by schedule(), marked `scheduled`) are in here too. A bridge restart on 4 Nov 16:36
// interrupted one tick of each; they were kept as unknown work and refused ALL automatic work for 2.5 days (no finished rows, no wakes, held results never delivered).
// A scheduled tick fires again by itself, and a delivery made inside a tick is tracked by its own delivery record, so the interrupted wrapper owes nothing.
// 'stalled-bot-check' only looks for quiet bots; each wake it makes is its own guarded operation.
export const SELF_SETTLING = new Set(['terminal-health', 'agent-health', 'agent-health-start', 'canary', 'canary-start', 'browser-cleanup', 'usage-alerts', 'new-base-move', 'bot-events', 'held-delivery', 'stalled-bot-check']);
// 16 Nov: one failed tick of the five-minute usage check was kept as unknown work inside the running bridge and refused ALL automatic work for about
// 11 hours, because only a bridge start forgot it. One test, used both at start and when an operation finishes: such a wrapper owes nothing.
const owesNothing = row => row.kind !== 'delivery' && (row.scheduled === true || SELF_SETTLING.has(String(row.label)));
const referenceKey = value => JSON.stringify(value && typeof value === 'object' ? Object.keys(value).sort().map(key => [key, value[key]]) : value ?? null);
export function createAutomaticActionBarrier({ file, env = process.env, stat = fs.lstatSync,
  operationsDir, now = Date.now, settleDelivery = null } = {}) {
  let draining = false, storageBlocked = false;
  const active = new Map(), retained = new Map(), timers = new Set(), deliveries = new Map();
  // Retention scope comes from the operation type, both live and after restart.
  // Storage failures still block globally through storageBlocked.
  const retain = (row, reason) => retained.set(row.id, { id: row.id,
    label: String(row.label || 'automatic operation'), reference: row.reference ?? null,
    reason, ...(row.kind === 'delivery' ? { delivery: true } : {}) });
  const context = new AsyncLocalStorage();
  let omittedCompleted = 0;
  const trimCompleted = () => {
    const completed=[...deliveries.values()].filter(row=>['settled','failed-before-effect'].includes(row.state))
      .sort((a,b)=>a.at-b.at || a.id.localeCompare(b.id));
    for(const row of completed.slice(0,Math.max(0,completed.length-100))) {
      deliveries.delete(row.id);omittedCompleted++;
    }
  };
  const syncDirectory = () => {
    const fd = fs.openSync(operationsDir, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  };
  if (operationsDir) {
    try {
      for (const name of fs.readdirSync(operationsDir)) {
        const complete = name.endsWith('.receipt.json');
        if (!complete && !name.endsWith('.pending.json')) { storageBlocked = true; continue; }
        const pending = path.join(operationsDir, name);
        try {
          const row = JSON.parse(fs.readFileSync(pending, 'utf8'));
          if (row.version !== 1 || typeof row.id !== 'string' || name !== row.id + (complete ? '.receipt.json' : '.pending.json')) throw Error('invalid operation');
          if (complete) {
            if (row.kind !== 'delivery' || !['settled','failed-before-effect'].includes(row.state)) throw Error('invalid receipt');
            if (!deliveries.has(row.id)) deliveries.set(row.id, row);
            trimCompleted();
            continue;
          }
          // 1 Nov: a restart in the middle of a read-only poll (terminal-health, 18:08 on 31 Oct) left a marker that froze EVERY automatic
          // action until someone cleaned it by hand. Polls that only look, never send, settle themselves; deliveries and anything else are still retained.
          // Missing identity is not evidence that no effect happened. Anonymous
          // unknown operations remain retained; pre-effect refusals settle at their source.
          if (owesNothing(row)) { try { fs.unlinkSync(pending); } catch { storageBlocked = true; } continue; }
          if (row.kind === 'delivery') {
            // S2.35: ask the receiver's own record whether the delivery landed (token string = yes, false = no). Never replay it.
            let found = null;
            try { found = settleDelivery ? settleDelivery(row) : null; } catch { found = null; }
            if (typeof found === 'string' && found || found === false) {
              const done = found === false ? {...row, state:'failed-before-effect', receipt:null, outcome:'absent-at-receiver'} : {...row, state:'settled', receipt:found, outcome:'found-at-receiver'};
              const tmp = path.join(operationsDir, row.id + '.receipt.json.settling');
              try {
                fs.writeFileSync(tmp, JSON.stringify(done)); fs.renameSync(tmp, path.join(operationsDir, row.id + '.receipt.json')); fs.unlinkSync(pending);
                deliveries.set(row.id, done); trimCompleted(); continue;
              } catch { /* could not record the outcome: stay retained, locally */ }
            }
            deliveries.set(row.id, {...row, state:'uncertain'});
            retain(row, 'interrupted operation');
            continue;
          }
          retain(row, 'interrupted operation');
        } catch { storageBlocked = true; }
      }
    } catch (error) { if (error.code !== 'ENOENT') storageBlocked = true; }
  }
  // The only pause there is: real maintenance (draining, storage trouble, startup or marker). An unsettled operation is NOT one:
  // it is never replayed, and it refuses only the same label and reference (see execute), never unrelated work.
  const reason = () => {
    if (draining) return 'bridge draining';
    if (storageBlocked) return 'automatic operation storage unavailable';
    if (env.TC_PAUSE_AUTOMATIC_ACTIONS === '1') return 'startup maintenance pause';
    if (!file) return null;
    try { stat(file); return 'maintenance marker'; }
    catch (error) { return error.code === 'ENOENT' ? null : 'maintenance marker unreadable'; }
  };
  const status = () => {
    const why = reason();
    return { protocol: 'registered-automatic-drain-v1', paused: Boolean(why), reason: why, quiescence_verified: false,
      active: [...active.values()].map(({ id, label, reference }) => ({ id, label, reference })),
      retained: [...retained.values()], deliveries:[...deliveries.values()],
      delivery_history:{completed_limit:100,completed_omitted:omittedCompleted,pending_retained_in_full:true},timers: timers.size };
  };
  const refused = () => ({ error: 'Automatic actions are paused for maintenance.', paused: true, notSent: true, ok: false });
  const beginDrain = () => {
    draining = true;
    for (const cancel of [...timers]) {
      try { cancel(); timers.delete(cancel); } catch { storageBlocked = true; }
    }
  };
  const execute = (action, { label = 'automatic operation', reference = null, kind, receipt, scheduled = false } = {}) => {
    // An already admitted callback may finish its own delivery during drain.
    // A detached callback cannot acquire this exception after its parent returns.
    const admitted = kind === 'delivery' && active.has(context.getStore());
    if (reason() && !(admitted && !storageBlocked)) return refused();
    // S2.35: an unsettled operation blocks only a new one with the SAME label and reference, never unrelated automation.
    // A delivery is the same item when its source and terminal match, whatever label an older record carries.
    const same = kind === 'delivery'
      ? r => r.delivery && r.reference?.source_id === reference?.source_id && r.reference?.pane_id === reference?.pane_id
      : r => !r.delivery && r.label === String(label || 'automatic operation') && referenceKey(r.reference) === referenceKey(reference);
    if ([...retained.values()].some(same))
      return { error: kind === 'delivery' ? 'An earlier delivery of this item is still unsettled; it is not replayed.' : 'An earlier run of this same operation is still unsettled; it is not repeated.', notSent: true, ok: false };
    const row = { version: 1, id: randomUUID(), label, reference, at: now(), ...(scheduled ? { scheduled: true } : {}), ...(kind ? {kind,state:'pending'} : {}) };
    const pending = operationsDir && path.join(operationsDir, row.id + '.pending.json');
    if (pending) {
      try {
        fs.mkdirSync(operationsDir, { recursive: true, mode: 0o700 });
        const fd = fs.openSync(pending, 'wx', 0o600);
        try { fs.writeFileSync(fd, JSON.stringify(row)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        syncDirectory();
      } catch {
        storageBlocked = true;
        return { ...refused(), error: 'Automatic operation intent could not be persisted; nothing was started.' };
      }
    }
    active.set(row.id, row); // register synchronously, before invoking any callback
    if (kind === 'delivery') deliveries.set(row.id, row);
    const finish = (value, rejected = false) => {
      let proof = null;
      let settlementPersisted = kind !== 'delivery' || !pending;
      if (kind === 'delivery' && !rejected && !value?.uncertain) {
        try { proof = receipt(value); } catch { /* unverified receipt remains uncertain */ }
        if (typeof proof !== 'string' || !proof) proof=null;
      }
      const beforeEffect = !rejected && value?.notSent === true && !value?.uncertain;
      const unknown = kind === 'delivery' ? !proof && !beforeEffect
        : rejected || value?.uncertain === true || (Boolean(value?.error) && value?.notSent !== true);
      if (kind === 'delivery') {
        Object.assign(row, {state:unknown?'uncertain':beforeEffect?'failed-before-effect':'settled', receipt:proof || null});
        if (pending) {
          try {
            const tmp=pending+'.settling', fd=fs.openSync(tmp,'wx',0o600);
            try { fs.writeFileSync(fd,JSON.stringify(row));fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
            fs.renameSync(tmp,unknown?pending:path.join(operationsDir,row.id+'.receipt.json'));syncDirectory();
            settlementPersisted=true;
          } catch {
            row.state='uncertain';row.receipt=null;storageBlocked=true;
            retain(row, 'delivery receipt persistence failed');
          }
        }
      }
      if (unknown && !owesNothing(row)) retain(row, 'operation outcome unknown');
      else if (pending && settlementPersisted) {
        try { fs.unlinkSync(pending); syncDirectory(); }
        catch { storageBlocked = true; retain(row, 'operation settlement could not be persisted'); }
      }
      active.delete(row.id);
      trimCompleted(); // metadata on disk is retained; never trim pending/uncertain work
      return value;
    };
    try {
      const value = context.run(row.id, action);
      if (value && typeof value.then === 'function') return Promise.resolve(value).then(
        result => finish(result), error => { finish(null, true); throw error; });
      return finish(value);
    } catch (error) { finish(null, true); throw error; }
  };
  return {
    get paused() { return Boolean(reason()); }, get maintenancePaused() { return Boolean(reason()); }, status, beginDrain,
    get draining() { return draining; },
    // Host-selected additive evidence reads only. No durable execution intent,
    // replay, or inherited admission for a nested delivery. Drain still awaits it.
    observe(action, { label = 'passive observation' } = {}) {
      if (draining) return refused();
      const id = randomUUID();
      active.set(id, { id, label, reference: null });
      const finish = () => active.delete(id);
      try {
        const value = context.run(undefined, action);
        if (value && typeof value.then === 'function') return Promise.resolve(value).finally(finish);
        finish();
        return value;
      } catch (error) { finish(); throw error; }
    },
    run: execute,
    delivery(reference, action, {receipt = value => value?.received === true && typeof value.receipt === 'string' ? value.receipt : null} = {}) {
      if (!reference || typeof reference.source_id !== 'string' || !reference.source_id || typeof reference.pane_id !== 'string') return refused();
      return execute(action,{kind:'delivery',label:'automatic delivery',reference,receipt});
    },
    // options may be a function of the call's arguments, so each guarded call names its own label and reference.
    guard(action, options) { return (...args) => execute(() => action(...args), typeof options === 'function' ? options(...args) : options); },
    registerTimer(cancel) {
      if (draining) { cancel(); return () => {}; }
      timers.add(cancel);
      return () => timers.delete(cancel);
    },
    persistPause() {
      if (!file) return { ok: false, error: 'No persistent maintenance marker is configured.' };
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        let fd;
        try { fd = fs.openSync(file, 'wx', 0o600); }
        catch (error) { if (error.code === 'EEXIST') return { ok: true, existing: true }; throw error; }
        try { fs.writeFileSync(fd, JSON.stringify({ version: 1, kind: 'maintenance', at: now() })); fs.fsyncSync(fd); }
        finally { fs.closeSync(fd); }
        const parent = fs.openSync(path.dirname(file), 'r');
        try { fs.fsyncSync(parent); } finally { fs.closeSync(parent); }
        return { ok: true };
      } catch {
        storageBlocked = true;
        return { ok: false, error: 'Maintenance marker could not be persisted.' };
      }
    },
    schedule(action, { label, ms, set = setInterval, clear = clearInterval,
      once = false, onError = () => {} } = {}) {
      let unregister = () => {};
      const tick = () => {
        if (once) unregister();
        try {
          const value = execute(action, { label, scheduled: true });
          return value && typeof value.then === 'function' ? value.catch(error => { onError(error); }) : value;
        } catch (error) { onError(error); }
      };
      const timer = set(tick, ms);
      unregister = this.registerTimer(() => clear(timer));
      timer.unref?.();
      return timer;
    },
    async drain({ timeoutMs = 5000, pause = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
      beginDrain();
      const deadline = now() + Math.max(0, timeoutMs);
      while (active.size && now() < deadline) await pause(Math.min(25, Math.max(0, deadline - now())));
      const observed = status();
      return { ...observed, settled: !active.size && !retained.size && !storageBlocked && !timers.size };
    },
  };
}
