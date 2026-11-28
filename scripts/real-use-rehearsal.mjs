#!/usr/bin/env node
// Real-use rehearsal (S1.7): before a ship, the last weeks of Noam's real traffic are played again, by its shape, against the bridge
// code that is about to go live, on fresh copies of every bot, with stand-in agents on a virtual clock. Nothing live is written, no
// cloud model is called, nothing is drawn on his screen. Each of his messages gets a verdict in the scorecard's terms.
//
//   node scripts/real-use-rehearsal.mjs [--source <checkout>] [--trace <file>] [--save-trace <file>] [--bot <id>] [--days 28] [--json <out>]
//
// --source  the code under test (default: this checkout). The traffic is read from the live records (read-only) unless --trace
//           names a file saved by an earlier run. Exit 1 when any verdict fails.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { realTrace, pickWake } from './lib/rehearsal-trace.mjs';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg = (name, def = null) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const source = path.resolve(arg('source', repo)), only = arg('bot'), days = Number(arg('days', 28));
const SWEEP = 30_000, GAP = 45 * 60_000, DRAIN = 90 * 60_000, BOUND = 3 * 60_000;
const load = (f) => import(pathToFileURL(path.join(source, f)).href);

// One clock for everything the bridge reads. It jumps from event to event, and between jumps it runs at real speed, so a wait
// that the bridge measures against it (a lock, a retry) still ends.
const realNow = Date.now.bind(Date), clock = { base: 0, real: realNow(), get t() { return this.base + (realNow() - this.real); }, set t(v) { this.base = v; this.real = realNow(); } };
const settle = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

const traceFile = arg('trace');
const trace = traceFile ? JSON.parse(fs.readFileSync(traceFile, 'utf8')) : await realTrace({
  botsDir: path.join(os.homedir(), '.config/termcontrol/bots'), releasesDir: path.join(os.homedir(), '.cache/termfleet/releases'), days,
  ledgerFile: path.join(process.env.TERMFLEET_REQ_DIR || path.join(os.homedir(), '.local/share/termfleet/requirements'), 'ledger.jsonl'),
  readState: (await import(pathToFileURL(path.join(repo, 'termcontrol/bridge/bot-stores.mjs')).href)).readBotState,
  says: await (async () => { // the bridge's own reply checks, from this checkout, so the stand-in can say the same kind of thing
    const { brokenHandoff, unprovenClaim } = await import(pathToFileURL(path.join(repo, 'termcontrol/bridge/bots.mjs')).href), { claimsWaiting } = await import(pathToFileURL(path.join(repo, 'termcontrol/bridge/waiting-claim.mjs')).href);
    return (text) => [brokenHandoff(text, [], 0) && 'promise', unprovenClaim(text) && 'claim', claimsWaiting(text) && 'waiting'].filter(Boolean);
  })() });
if (arg('save-trace')) fs.writeFileSync(arg('save-trace'), JSON.stringify(trace));
Date.now = () => clock.t;
if (process.env.REHEARSAL_TRACE) { const st = globalThis.setTimeout, seenAt = new Set(); globalThis.setTimeout = (fn, ms, ...a) => { if (ms > 300) { const where = new Error().stack.split('\n').slice(2, 5).join(' | '); if (!seenAt.has(where)) { seenAt.add(where); console.error('LONG TIMER', ms, where); } } return st(fn, ms, ...a); }; }

const { Bots } = await load('termcontrol/bridge/bots.mjs');
const { checkBotEvents } = await load('termcontrol/bridge/bot-events.mjs');
const { recoverBotHelpers } = await load('termcontrol/bridge/helper-recovery.mjs');
const { loadStrictRequirementsLedger } = await load('termcontrol/bridge/bot-requirements-command.mjs');
const { moveToRecord, RecordKeeper } = await load('termcontrol/bridge/chat-record.mjs');

/** Compress a real timeline: a quiet stretch longer than GAP counts as GAP. */
function compress(times) {
  const map = new Map(); let last = null, v = 0;
  for (const t of [...new Set(times)].sort((a, b) => a - b)) { v += last == null ? 0 : Math.min(t - last, GAP); map.set(t, v); last = t; }
  return (t) => map.get(t);
}

async function play(b) {
  // In memory when it can be: the bridge makes every write durable, and on a disk that is most of the run time.
  const root = fs.mkdtempSync(path.join(fs.existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir(), 'tf-rehearsal-')), dir = path.join(root, 'bots'), home = path.join(root, 'home');
  for (const f of ['.codex', '.claude']) fs.mkdirSync(path.join(home, f), { recursive: true });
  const start = 1_800_000_000_000, events = b.events;
  const v = compress([...events.map((e) => e.at), ...(b.wakes || []).map((w) => w.at)]), restarts = [], cutDone = new Set();
  clock.t = start; clock.began = realNow();
  const log = { runs: [], sides: [], nudges: [], checks: [], unlinked: new Set(), sends: [] }, replayOf = new Map(), seeded = { findings: new Set() }; // real terminal -> its replayed one
  const panes = new Map(); let paneN = 0;
  // Which of the replayed messages an entry is: its marker M-<n> (a turn can start before send() returns).
  // Only an entry of his message itself (`of`), never a note that quotes it.
  const byN = new Map(), nOfRow = new Map(), nOf = (e) => {
    // A message of his that reached a running turn and was left for the next one comes back wrapped in his words, without `of`.
    // An entry that carries his message but does not name it (`of`) is counted: the list should always say whose it is.
    if (!e.of) { const n = !/^\[Event, not from Noam/.test(String(e.words || '')) ? Number(/\bM-(\d+) (?:message|scheduled reminder)\./.exec(String(e.words || ''))?.[1]) || null : null; if (n) log.unlinked.add(`${e.id}:${String(e.words).replace(/\s+/g, ' ').replace(/M-\d+/g, 'M-n').slice(0, 40)}`); return n; }
    if (!nOfRow.has(e.of)) { const n = Number(/^M-(\d+) (?:message|scheduled reminder)\.$/.exec(String(current?.messages(current.list()[0].id).findLast((r) => r.id === e.of)?.text || ''))?.[1]) || null; if (n) nOfRow.set(e.of, n); return n; }
    return nOfRow.get(e.of);
  };
  const turnOf = (bots, id) => bots.queues.entries(id, ['taken', 'running']).map((e) => byN.get(nOf(e))).find(Boolean);
  let pending = []; // { at, fire, turn }
  // A turn no message of his started is played as the next recorded real turn of the same kind (helper finished, recovery, or the
  // bridge's own follow-up of a reply): the stand-in repeats what the real bot tried there; the bridge decides what it allows.
  // Matched by time: the unused recorded turn of the same kind nearest to now on the compressed clock, within an hour.
  const usedWakes = new Set(), wakeNear = (k, words) => pickWake({ wakes: b.wakes || [], used: usedWakes, raised, kind: k, words, now: clock.t, at: (w) => start + v(w.at) });
  const wakeKind = (words) => /Automatic helper recovery/.test(words) ? 'recovery' : /has finished|ended turn|turn ended|finished its turn/.test(words) ? 'helper-finished' : 'chained';
  let lastRoot = null;
  // A recorded turn of his bot that this replay did not cause by itself within 10 minutes (its trigger is not replayed: a closing
  // reply, a left-over mid-turn message, a check of his) is raised as a neutral note at that time; the bridge turns it into a turn.
  const raised = new Set();
  const raiseMissing = () => {
    for (const w of b.wakes || []) {
      if (usedWakes.has(w) || raised.has(w) || start + v(w.at) + 10 * 60_000 > clock.t || start + v(w.at) + 60 * 60_000 < clock.t) continue;
      raised.add(w);
      const mark = ` [rehearsal wake ${(b.wakes || []).indexOf(w)}]`;
      current.wake(id, ({ 'helper-finished': 'Rehearsal note: the terminal agent you started has finished.', recovery: 'Automatic helper recovery: a helper was idle.', chained: 'Rehearsal note: a follow-up.' }[w.kind] || 'Rehearsal note.') + mark, w.kind === 'helper-finished' ? 'helper-finished' : undefined, { quiet: true });
    }
  };
  const make = () => {
    const bots = new Bots({ dir, checks: { home, socket: '/nonexistent' }, notify: () => {},
      fill: (bot) => (turnOf(bots, bot.id)?.turn?.fresh ? 18 : null),
      side: async () => { log.sides.push({ at: clock.t }); return { text: 'About: a quick answer while it works. Stand-in side answer.' }; },
      run: (runner, text, options = {}) => {
        // A plan switch first asks the other provider to confirm the carried-over context: a working provider confirms it.
        if (options.extras?.validateHandoff) {
          const sw = bots.read(bots.list()[0].id).providerSwitch, context = sw && JSON.parse(fs.readFileSync(path.join(bots.folder(bots.list()[0].id), sw.file), 'utf8'));
          options.onEvent?.({ session: `standin-${clock.t}` }); log.checks.push({ at: clock.t });
          return Promise.resolve({ text: JSON.stringify(context?.receipt || {}) });
        }
        const id = bots.list()[0].id, taken = bots.queues.entries(id, ['taken', 'running']).map(nOf).filter(Boolean);
        const turnId = bots.running.get(id)?.turnId, again = turnId && log.runs.some((r) => r.turnId === turnId);
        // The bridge may ask again inside one turn (a reply it sends back to be rewritten): that is the same turn, and quick.
        const ev = taken.map((x) => byN.get(x))[0], words = bots.queues.entries(id, ['taken', 'running']).map((e) => String(e.words || '')).join('\n') || String(text);
        const kind = ev ? (ev.kind === 'routine' ? 'routine' : 'owner') : wakeKind(words);
        // S1.7: a correction of a held reply is written like a real agent would: the same answer without what the check refused.
        // It is not one of the real background turns, so it takes none of their places.
        const correcting = /Your reply was not shown to Noam|^\[Testing handoff blocked\]|^\[Closing reply needed\]/m.test(words), correction = !ev && correcting;
        const wake = !ev && !again && !correction ? wakeNear(kind, words) : null, about = [...panes.values()].find((p) => words.includes(p.id));
        // Whose work this turn is: his message, a schedule, or (for a turn he did not start) the work it follows up.
        const root = kind === 'owner' ? 'owner' : kind === 'routine' ? 'routine' : about?.root || lastRoot || 'none';
        if (!again) lastRoot = root;
        const plan = ev ? { ...ev.turn, helpers: ev.helpers, ...(correcting ? { says: [] } : {}) } : wake || {};
        // S1.7: whether the entries of this turn owe a reply, as stored on them (before the stored field: his message or a result did).
        const owes = bots.queues.entries(id, ['taken', 'running']).some((e) => (e.owes ? e.owes === 'reply' : Boolean(e.of || e.eventId)));
        // A correction answers for the entries whose reply was held (they end `held`, never shown): his messages among them.
        const heldIds = new Set(bots.queues.entries(id, ['taken', 'running']).flatMap((e) => e.correctionOf || []));
        const answers = heldIds.size ? bots.messages(id).filter((r) => r.entry === 'waiting' && heldIds.has(r.id)).map(nOf).filter(Boolean) : [];
        const dur = again ? 5_000 : plan.dur ?? 20_000, run = { at: clock.t, taken, turnId, again, kind, root, owes, answers };
        if (!taken.length) run.why = (bots.queues.entries(id, ['taken', 'running']).map((e) => String(e.words).replace(/\s+/g, ' ').slice(0, 90))[0]) || String(text).replace(/\s+/g, ' ').slice(-120);
        log.runs.push(run);
        // Its real turn was cut by a restart: the same point of this turn is cut once (a resumed turn runs to its end).
        if (!again && ev?.turn?.cut != null && !cutDone.has(ev)) { cutDone.add(ev); inputs.push({ at: clock.t + ev.turn.cut, restart: true }); inputs.sort((a, z) => a.at - z.at); }
        const saved = bots.read(id);
        if ((saved.active || saved.provider) === 'codex') options.onEvent?.({ session: saved.sessions?.codex || `standin-${clock.t}` });
        // The helpers its real turn started, at the same point of the turn.
        for (const h of again ? [] : plan.helpers || []) pending.push({ at: clock.t + h.after, fire: () => {
          const ask = bots.askStart({ botId: id, issuingTurnId: turnId }, { form: 'task', provider: 'codex', task: `Helper work ${paneN + 1}`, requestIds: h.reqs || [] });
          if (!ask.ok) return;
          const pane = `terminal-00000000-0000-4000-8000-${String(++paneN).padStart(12, '0')}-0000-4000-8000-000000000000`;
          bots.settleStart(id, { id: ask.id, state: 'started', pane });
          const file = path.join(bots.folder(id), 'helpers.json'); let list = []; try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* the first */ }
          list.push({ paneId: pane, provider: 'codex', task: `Helper work ${paneN}`, name: `Helper ${paneN}`, at: clock.t }); fs.writeFileSync(file, JSON.stringify(list));
          // As a real helper: its record has no conversation id at start; its terminal's status shows one once it runs, and the
          // bridge binds it on its 30 s pass.
          const conversation = randomUUID();
          pending.push({ at: clock.t + 30_000, fire: () => bots.bindHelperConversations?.(id, [{ id: pane, provider: 'codex', sessionId: conversation }]) });
          const ends = clock.t + (h.runs == null ? 10 * 60_000 : Math.min(h.runs, GAP)), blip = compress([0, ...h.blips]);
          if (h.pane) replayOf.set(h.pane, pane);
          panes.set(pane, { id: pane, n: paneN, ends, blips: h.blips.map((x) => ends + blip(x)), session: `helper-${paneN}`,
            root, old: Boolean(h.old), reqs: h.reqs || [], kind, about: about?.id || null, at: clock.t, his: kind === 'owner', stale: Boolean(ask.stale), onFindings: (h.reqs || []).some((r) => seeded.findings.has(r)) });
        } });
        // Work it sent to a helper it had already started goes through the bridge's own admission for a send (the step the send command
        // asks before anything is typed). Nothing is typed here; the bridge decides whether such a send is let through.
        for (const sd of again ? [] : plan.sends || []) pending.push({ at: clock.t + sd.after, fire: () => {
          const to = replayOf.get(sd.pane); if (!to) return;
          const delivery = `D-${Math.random().toString(16).slice(2, 10)}`;
          const r = bots.noteDelivery(id, { state: 'asked', delivery, pane: to, provider: 'codex', to: 'a helper', words: 'More work for the helper.', kind: 'send', owes: sd.reqs.length > 0, task: 'Helper work', requestIds: sd.reqs });
          if (!r?.ok) return;
          log.sends.push({ at: clock.t, root, kind, reqs: sd.reqs, old: sd.old, outcome: sd.outcome || 'received' });
          // As in his real traffic: refused or lost where the record says so; otherwise typed, found in the helper's record, and worked on.
          if (sd.outcome === 'refused') bots.noteDelivery(id, { delivery, state: 'refused', reason: 'Refused, as it was in the real traffic.' });
          else if (sd.outcome === 'lost') bots.deliveries.set(id, delivery, 'lost', { reason: 'Lost, as it was in the real traffic.' });
          else { bots.noteDelivery(id, { delivery, state: 'received' }); const p = panes.get(to); if (p) p.ends = Math.max(p.ends, clock.t + 2 * 60_000); }
        } });
        return new Promise((resolve) => pending.push({ turn: true, at: clock.t + dur, fire: () => resolve({ text: `About: your message. Stand-in answer ${taken.length ? 'to ' + taken.map((x) => 'M-' + x).join(', ') : 'to a note ' + log.runs.length}.${(plan.says || []).map((k) => ({ promise: ' I\'ll start a helper agent for this.', claim: ' All done.', waiting: ' I am waiting for your answer.' })[k] || '').join('')}${plan.question ? '\n\n[question]\nWhich way should I go?\n- One way\n- The other way\n[/question]' : ''}` }) }));
      } });
    bots.requirementsDir = path.join(root, 'req'); bots.ownerWordsBase = root; bots.preflight = () => ({ ok: true }); bots.terminalDigest = () => ''; bots.liveNow = () => null;
    // The helper's own record, as the bridge reads it to see whether a send was received: the stand-in helper keeps one that has it.
    bots.receiverRecords = { transcriptPath: () => null, fresh: () => ({ session_id: 'standin-helper', file: 'standin-record.jsonl', offset: 1 }) };
    return bots;
  };
  // A fresh copy of the bot: its plan, backup plan and store; the chat begins empty.
  let current = make();
  const { bot } = current.create({ name: 'Rehearsal', cwd: root, provider: b.provider || 'codex', fallback: b.fallback && b.fallback !== b.provider ? b.fallback : null });
  const id = bot.id; { const s = current.read(id); s.active = b.active || s.provider; current.write(s); }
  // The requests his real starts named exist in this chat as his open requests, captured a day before the replay begins; those that had
  // saved findings have them from then too. A start names them, and the bridge judges it as it would live.
  {
    const ids = [...new Set([...events.flatMap((e) => [...(e.helpers || []), ...(e.sends || [])]), ...(b.wakes || []).flatMap((w) => [...w.helpers, ...(w.sends || [])])].flatMap((h) => h.reqs || []))];
    const at = start - 24 * 3_600_000 - 60_000, withFindings = new Set(trace.findings || []), req = current.reqDir();
    fs.mkdirSync(req, { recursive: true });
    fs.appendFileSync(path.join(req, 'ledger.jsonl'), ids.map((rid) => [JSON.stringify({ v: 1, e: 'capture', id: rid, n: Number(rid.slice(2)), words: 'An earlier request of his.', msgId: 'earlier', at, project: 'rehearsal', source: `bot:${id}`, askN: null, part: 1, of: 1, kind: 'sentence', topics: [] }),
      ...(withFindings.has(rid) ? [JSON.stringify({ v: 1, e: 'status', id: rid, status: 'partial', note: 'saved findings', evidence: 'findings.md', by: 'rehearsal', at: at + 1, recordedAt: at + 1 })] : [])].join('\n')).join('\n') + (ids.length ? '\n' : ''));
    seeded.findings = new Set(ids.filter((rid) => withFindings.has(rid)));
  }
  let keeper = null;
  if (b.record) { await moveToRecord(current.folder(id), { approved: true }); keeper = new RecordKeeper({ retryMs: 50 }); keeper.keep(current.folder(id)); current = make(); }
  const paneList = () => [...panes.values()].map((p) => ({ id: p.id, provider: 'codex', alive: true, sessionId: p.session, runtimeRunId: p.session,
    turn: clock.t < p.ends ? 'working' : 'idle', producing: p.blips.some((t) => t > clock.t - SWEEP && t <= clock.t), updatedAt: clock.t, stalledForMs: 0 }));
  const seen = new Map();
  const sweep = async () => {
    try {
      await recoverBotHelpers({ bots: current, panes: paneList(), items: [...loadStrictRequirementsLedger(current.reqDir()).items.values()], readAsk: async () => null,
        readScreen: async () => '› ', nudge: async (pane) => { log.nudges.push({ at: clock.t, pane: pane.id }); return { ok: true }; }, log: () => {} });
    } catch { /* no ledger yet */ }
    if (process.env.REHEARSAL_TRACE) console.error('  recover done');
    // (`head`: the code-change watch reads git; no rehearsed bot watches a folder.)
    await checkBotEvents({ bots: current, panes: paneList(), available: true, seen, readAsk: async () => null, readScreen: async () => '› ', answer: async () => ({}), closeCheck: () => [], head: () => null });
    current.retryDue?.();
  };
  // The input: his messages and routines, Stop, and the bridge restarts, on the compressed clock.
  const inputs = events.map((e) => ({ at: start + v(e.at), e })).sort((a, z) => a.at - z.at);
  const sent = [], stats = { sweeps: 0, sweepMs: 0 }; let n = 0, nextSweep = start; const end = (inputs.at(-1)?.at ?? start) + DRAIN;
  for (let guard = 0; guard < 2_000_000; guard++) {
    const busy = current.running.size || (current.queues.get(id) || []).length || pending.length || [...panes.values()].some((p) => clock.t < p.ends + 2 * SWEEP)
      || current.handOffs.all(id).some((e) => ['asked', 'started', 'working', 'finished'].includes(e.state));
    const nextInput = inputs[0]?.at ?? Infinity, nextBlip = Math.min(Infinity, ...[...panes.values()].flatMap((p) => p.blips.filter((t) => t > clock.t)));
    const to = busy ? Math.min(nextSweep, nextInput, ...pending.map((x) => x.at)) : Math.min(nextInput, nextBlip, end + 1);
    if (to > clock.t) clock.t = to;
    if (clock.t > end || (process.env.REHEARSAL_STOP_MS && realNow() - clock.began > Number(process.env.REHEARSAL_STOP_MS))) break;
    for (const x of pending.filter((p) => p.at <= clock.t)) { pending.splice(pending.indexOf(x), 1); x.fire(); await settle(); }
    while (inputs[0] && inputs[0].at <= clock.t) {
      const i = inputs.shift();
      if (i.restart) { // A hard stop: the turn in hand never ends. A new process picks up after 3 s, as server.mjs does.
        restarts.push(clock.t);
        current.closing = true; pending = pending.filter((p) => !p.turn);
        current = make(); const fresh = current; pending.push({ at: clock.t + 3_000, fire: () => fresh.resumeInterrupted() }); continue;
      }
      if (i.e.kind === 'stop') { current.stop(id); continue; }
      byN.set(++n, i.e);
      const r = current.send(id, `M-${n} ${i.e.kind === 'routine' ? 'scheduled reminder' : 'message'}.`, i.e.kind === 'routine' ? { sendId: `auto-${n}` } : { owner: true, sendId: `s-${n}` });
      if (r?.message?.id) sent.push({ id: r.message.id, at: clock.t, kind: i.e.kind, n });
      await settle();
    }
    if (!current.running.size) raiseMissing();
    if (!busy || clock.t >= nextSweep) { const s0 = realNow(); await sweep(); stats.sweeps++; stats.sweepMs += realNow() - s0; nextSweep = clock.t + SWEEP; }
    await settle();
    if (process.env.REHEARSAL_DEBUG && guard % 500 === 0) console.error(`step ${guard} virtual ${Math.round((clock.t - start) / 60_000)}/${Math.round((end - start) / 60_000)} min, sweeps ${stats.sweeps} (${stats.sweepMs} ms), busy ${Boolean(busy)}, runs ${log.runs.length}, inputs left ${inputs.length}`);
  }
  const rows = current.messages(id);
  if (process.env.REHEARSAL_DUMP) fs.writeFileSync(process.env.REHEARSAL_DUMP, rows.map((r) => JSON.stringify({ ...r, at: r.at - start })).join('\n'));
  keeper?.close();
  fs.rmSync(root, { recursive: true, force: true });
  return { b, rows, log, sent, panes, restarts };
}

/** The verdict, per message of his, in the scorecard's terms; and what the chat shows that nothing caused. */
function judge({ b, rows, log, sent, panes, restarts }) {
  // A reply names the start of its turn; the clock runs on between that start and the model call, by a few milliseconds.
  const fails = [], replyTo = (run) => rows.find((r) => r.role === 'bot' && !r.side && Number(r.answered) <= run.at && run.at - Number(r.answered) < 2_000);
  let lastFirst = -1;
  for (const m of sent) {
    const runs = log.runs.filter((r) => !r.again && r.taken.includes(m.n)), first = runs[0];
    const stopped = rows.some((r) => r.entry === 'waiting' && r.of === m.id && r.state === 'cancelled');
    if (!runs.length) { if (!stopped) fails.push({ kind: 'silent', msg: m.n, what: `a ${m.kind} message never reached the bot` }); continue; }
    if (runs.length > 1 && !restarts.some((t) => t >= first.at && t <= runs.at(-1).at)) fails.push({ kind: 'answered-twice', msg: m.n, what: `taken into ${runs.length} turns` });
    const idx = log.runs.filter((r) => !r.again).indexOf(first);
    if (idx < lastFirst) fails.push({ kind: 'out-of-order', msg: m.n, what: 'answered before a message that came earlier' });
    lastFirst = Math.max(lastFirst, idx);
    // Started late: the bot had no turn of its own running for longer than the bridge's own alarm, and did not take it.
    const before = log.runs.filter((r) => !r.again && r.at < first.at), freeAt = Math.max(m.at, ...before.map((r) => replyTo(r)?.at ?? r.at));
    if (first.at - freeAt > BOUND && !restarts.some((t) => t > m.at && t <= first.at)) fails.push({ kind: 'slow-start', msg: m.n, what: `waited ${Math.round((first.at - freeAt) / 60_000)} min while the bot was free` });
    // (A routine whose answer has nothing new is kept quiet on purpose: no reply is right for it.)
    if (m.kind !== 'routine' && !replyTo(first) && !log.runs.some((r) => !r.again && (r.answers || []).includes(m.n) && replyTo(r)) && !restarts.some((t) => t >= first.at)) fails.push({ kind: 'no-reply', msg: m.n, what: 'taken into a turn, but no reply was written', turnAt: first.at, sentAt: m.at });
  }
  // Results: a helper that finished is reported, or said lost in words; never left finished and untold.
  for (const e of rows.filter((r) => r.entry === 'hand-off' && r.state === 'finished')) fails.push({ kind: 'stuck-result', msg: null, what: 'a finished helper result was never reported' });
  // Status that says working when the work is over: a progress line, a quiet or overlong note, or a recovery nudge after the helper ended.
  for (const p of panes.values()) {
    const over = p.ends + 2 * SWEEP;
    const said = rows.filter((r) => r.at > over && ((r.role === 'event' && String(r.text).startsWith(`Helper ${p.n} ·`) && /· running \d+ min$/.test(r.text))
      || (r.role === 'stuck' && r.pane === p.id) || (r.role === 'event' && String(r.text).includes(p.id) && /has been working for|no recorded activity/.test(r.text))));
    for (const r of said) fails.push({ kind: 'false-working', msg: null, what: `"${String(r.text).replace(/Helper \d+/, 'a helper').replace(/terminal-[0-9a-f-]+/, 'its terminal').slice(0, 70)}" after that helper had finished` });
    for (const x of log.nudges.filter((x) => x.pane === p.id && x.at > over)) fails.push({ kind: 'false-working', msg: null, what: 'a recovery nudge to a helper that had finished' });
  }
  // TF-217: work nobody asked for. A helper the bridge let start for an old request (captured more than 12 h before), in a turn that
  // carried no message of his: a schedule or a follow-up turn resumed it by itself.
  // (The rule: a turn owed to his message may start work on any of his open requests in this chat; a routine only its own job, which
  // names no request; a turn owed to nothing starts nothing. Which turn is owed to what is followed here through the chain.)
  for (const p of panes.values()) if (p.root === 'none' || (p.root === 'routine' && p.reqs.length)) fails.push({ kind: 'unasked-work', msg: null, what: p.root === 'none' ? `a helper started in a ${p.kind} turn that no message or routine of his started` : `a routine's ${p.kind} turn started a helper for his requests` });
  // Work continued on saved findings more than a day old (or older than the code) without the mark to re-read the current state first.
  for (const p of panes.values()) if (p.onFindings && !p.stale) fails.push({ kind: 'stale-unmarked', msg: null, what: `a helper continued a request on day-old saved findings without being told to re-read first` });
  // TF-217: a helper replaced instead of continued. A new helper for the same request, started in the turn about the one that just
  // finished or went idle, while that one was still there to receive the follow-up.
  for (const p of panes.values()) { const a = p.about && panes.get(p.about); if (a && p.reqs.some((r) => a.reqs.includes(r)) && ['helper-finished', 'recovery'].includes(p.kind) && !rows.some((h) => h.entry === 'hand-off' && h.pane === p.id && h.couldNotContinue)) fails.push({ kind: 'replaced-helper', msg: null, what: `a ${p.kind} turn started a new helper for the same request instead of continuing the one it was about` }); }
  // S1.7, one record per fact: a visible reply from a turn whose entries owe no reply and that produced nothing new (no question card,
  // list or picture, no helper started or sent work).
  for (const run of log.runs.filter((r) => !r.again && !r.owes)) {
    const r = replyTo(run); if (!r || r.question || r.checklist || (r.media || []).length) continue;
    if (rows.some((h) => h.entry === 'hand-off' && Number(h.at) >= run.at && Number(h.at) <= Number(r.at) && h.state !== 'refused')) continue;
    fails.push({ kind: 'repeated-status', msg: null, what: `a ${run.kind} turn that owed no reply showed a status reply with nothing new` });
  }
  // Send door, step 3: a new helper for a request right after a follow-up to the helper that worked on it was refused, with no stored
  // "could not be continued" on the new hand-off: the request was replaced instead of continued, or the reason was lost.
  for (const p of panes.values()) {
    const refusedBefore = log.sends.some((sd) => sd.outcome === 'refused' && sd.at < p.at && p.at - sd.at < 2 * 3_600_000 && sd.reqs.some((r) => p.reqs.includes(r)));
    const told = rows.some((h) => h.entry === 'hand-off' && h.pane === p.id && h.couldNotContinue);
    if (refusedBefore && !told) fails.push({ kind: 'refused-follow-new-start', msg: null, what: `a new helper started for a request right after a follow-up to its helper was refused, without saying it could not be continued` });
  }
  // Work sent to a helper from a turn not owed to him (no message of his in its chain): visible and red until the send door checks it.
  for (const sd of log.sends.filter((x) => x.reqs.length && x.root !== 'owner')) fails.push({ kind: 'unowed-send', msg: null, what: `work sent to a helper from a ${sd.kind} turn owed to ${sd.root === 'routine' ? 'a routine' : 'no message of his'}` });
  // A row nobody caused: an error, except one that follows a restart.
  // A held draft (its record, shown as one quiet "held back to be rewritten" step) is not an error he sees.
  for (const r of rows.filter((r) => r.role === 'error' && !r.publication)) if (!restarts.some((t) => r.at >= t && r.at - t < 5 * 60_000)) fails.push({ kind: 'error-row', msg: null, what: String(r.text).replace(/M-\d+/g, 'M-n').slice(0, 90) });
  // The invariant: nothing waits open with no path to run.
  const open = rows.filter((r) => r.entry === 'waiting' && ['open', 'taken', 'running'].includes(r.state));
  if (open.length) fails.push({ kind: 'waits-forever', msg: null, what: `${open.length} waiting entr${open.length === 1 ? 'y' : 'ies'} still open at the end with nothing running` });
  const states = Object.fromEntries(Object.entries(Object.groupBy(rows.filter((r) => r.entry === 'waiting'), (r) => r.state)).map(([k, x]) => [k, x.length]));
  const why = Object.entries(Object.groupBy(log.runs.filter((r) => !r.taken.length), (r) => String(r.why).replace(/\d+/g, 'N').slice(0, 70))).map(([k, x]) => `${x.length} × ${k}`).sort((a, z) => parseInt(z) - parseInt(a)).slice(0, 8);
  const unlinkedHis = Object.entries(Object.groupBy([...log.unlinked], (x) => x.split(':').slice(1).join(':'))).map(([k, x]) => `${x.length} × ${k}`);
  return { bot: b.id, unlinkedEntries: unlinkedHis, messages: sent.length, turns: log.runs.filter((r) => !r.again).length, asksAgain: log.runs.filter((r) => r.again).length, turnsWithoutHisMessage: log.runs.filter((r) => !r.again && !r.taken.length).length, otherTurns: why, sides: log.sides.length, helpers: panes.size, waiting: states, fails };
}

const began = realNow(), results = [];
for (const b of trace.bots.filter((x) => (!only || x.id === only) && x.events.length)) {
  let r; try { r = judge(await play(b)); } catch (error) { r = { bot: b.id, fails: [{ kind: 'crash', what: String(error.stack || error).slice(0, 400) }] }; }
  results.push(r);
  const kinds = Object.entries(Object.groupBy(r.fails, (f) => f.kind)).map(([k, x]) => `${k} ${x.length}`).join(', ');
  console.log(`${r.fails.length ? 'FAIL' : 'ok  '} ${b.id} messages ${r.messages ?? '-'} turns ${r.turns ?? '-'} helpers ${r.helpers ?? '-'}${kinds ? ' · ' + kinds : ''}`);
}
const total = results.reduce((s, r) => s + r.fails.length, 0);
console.log(`rehearsal of ${source}: ${results.length} bots, ${results.reduce((s, r) => s + (r.messages || 0), 0)} messages, ${total} failures, ${Math.round((realNow() - began) / 1000)} s`);
if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify({ source, at: new Date(realNow()).toISOString(), results }, null, 1));
process.exit(total ? 1 : 0);
