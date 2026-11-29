// D97 (Noam 31 Oct): a change that touches Claude/provider switching or moves a bot between chat bases is shipped only
// after a private end-to-end check passed on that exact commit. The check writes a marker; the release script reads it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const PROTECTED = [
  /^termcontrol\/(?:bridge|app)\//,
  /^scripts\//,
  /^termcontrol\/core\//, // the conversation record
];
export const markerDir = () => process.env.TF_PRIVATE_CHECK_DIR || path.join(os.homedir(), '.local/share/termfleet/private-checks');
export const markerFile = (sha) => path.join(markerDir(), `${sha}.json`);
export const touched = (files) => (files || []).filter((f) => PROTECTED.some((re) => re.test(f)));
export const PRIVATE_MOVE_BOTS = ['92e6640f5c55', '6986898abbcb'];
// Every step the private move check prints; a receipt missing any of them is refused.
export const PRIVATE_MOVE_STEPS = [
  'the bot is in the list before the move',
  'without Noam\'s approval the move refuses and nothing changes',
  'an approval for another bot does not move this one',
  'the move works on the synthetic fixture while the bridge runs',
  'every line is identical after the move and no setting changed',
  'after the move the bot is STILL in the same list, as an ordinary row',
  'there is no second chat screen or second chat API',
  'the bot row shows on the phone',
  'tapping it opens the same chat screen with the same messages',
  'a sent message gets the (fake) answer on the same screen',
  'at desktop width the moved bot also opens the same screen',
  'Stop ends the running turn and nothing starts by itself after it',
  'his next message after Stop is answered once',
  'after a hard kill a report sent meanwhile is there exactly once',
  'the bot answers after the hard kill',
  'undo returns the old chat with everything said since',
  'the bot is back as a normal bot and no setting changed',
  'after undo the bot answers in the old chat',
  'only this bot\'s provider was ever started',
  'the other bot\'s chat was not touched',
  'no page errors',
];
// S2.29/S2.33: these rows are the executable recipe for the existing release
// receipt, not another task list or evidence store. Every row names the replaced
// authority, scope, fault, interruption boundary and actual failure tests.
export const RELEASE_SAFETY_ROWS = [
  {id:'scoped-completion',step:'Whole-request completion',scope:'Only indexed original repair requests and their exact owning sessions; ordinary task progress stays independent.',
    fault:'Missing, stale or malformed proof retains the repair; Stop and observations never execute this gate.',
    authority:'Proof admission cannot send input, close a pane or grant a request to another session.',
    rollback:'node scripts/tf-release.mjs rollback --yes',
    detector:'Rejected completion gives the exact missing-proof reason; corrupt indexed scope is not treated as empty.',
    sunset:'Replaces transcript assertions, editable passed flags and manual scope replacement as completion authority.',
    tests:['tests/reliability-gate.test.mjs','tests/reliability-intake.test.mjs','tests/fix-proof.test.mjs','tests/deployed-reply-evidence.test.mjs','termcontrol/test/reliability-completion.test.mjs']},
  {id:'reply-identity',step:'Saved replies and deleted chats',scope:'Existing exact bot generation and literal reply boundaries; no new automatic execution.',
    fault:'A removed or replaced chat refuses stale appends; rejected original replies remain copyable records.',
    authority:'Only explicit creation creates a bot directory; ordinary writes never recreate a deleted chat.',
    rollback:'node scripts/tf-release.mjs rollback --yes',
    detector:'Stale generation and rejected literal reply cases are exercised before release.',
    sunset:'Replaces implicit mkdir-on-write and parsing control words inside literal prompt blocks.',
    tests:['termcontrol/test/bot-generation.test.mjs','termcontrol/test/bot-lifecycle-admission.test.mjs','termcontrol/test/bot-remove.test.mjs','termcontrol/test/bot-menu-clean-asks.test.mjs','termcontrol/test/record-move-authority.test.mjs','termcontrol/test/chat-store.test.mjs','termcontrol/test/moved-bot-guard.test.mjs','tests/literal-reply-regression.test.mjs','termcontrol/test/reply-literal-ui.test.mjs','termcontrol/test/reply-recovery-ui.test.mjs']},
  {id:'owned-stop',step:'Stopping owned helper work',scope:'Explicit Stop with exact current owner, generation, enrollment and exclusive request assignment.',
    fault:'Missing or changed identity causes a refusal; an interruption request never claims confirmed completion.',
    authority:'ESC only to the exact owned live pane; no close, kill, Enter or unrelated terminal input.',
    rollback:'node scripts/tf-release.mjs rollback --yes',
    detector:'Unknown, shared, stale and cancelled continuations are negative controls.',
    sunset:'Replaces blanket helper interruption and automatic wake after a recorded cancellation.',
    tests:['termcontrol/test/helper-stop.test.mjs','termcontrol/test/stop-continuation-accountability.test.mjs']},
  {id:'finished-observation',step:'Showing a helper turn ending',scope:'Successful child-selected provider, exact accepted completion and current owner enrollment; observation-only during maintenance.',
    fault:'Unknown or stale identity produces no success row; a failed append remains retryable.',
    authority:'A finished observation has no execution, closing or success authority.',
    rollback:'node scripts/tf-release.mjs rollback --yes',
    detector:'Private phone and desktop reload/reconnect verify one visible conservative row; paused host effect guards remain active.',
    sunset:'Replaces aggregate-idle-only finished-row inference and observation-triggered automatic wake.',
    tests:['termcontrol/test/team-start-staging.test.mjs','termcontrol/test/helper-finished-projection.test.mjs','termcontrol/test/helper-finished-projection-ui.test.mjs','termcontrol/test/passive-helper-completion-process.test.mjs','termcontrol/test/passive-helper-publication.test.mjs']},
  {id:'owned-integration',step:'Keeping helper work before closing',scope:'Only exact registered helper-owned branches and worktrees; main and ordinary panes stay outside this policy.',
    fault:'Unknown authority or upstream drift refuses integration and closure; work stays in place.',
    authority:'Compare-and-swap target update only after isolated checks; no branch deletion or reset.',
    rollback:'node scripts/tf-release.mjs rollback --yes',
    detector:'Stale main, foreign ownership, uncommitted work and ref drift are exercised as failures.',
    sunset:'Replaces transcript-only closure and unchecked merge-base or unique-commit assumptions.',
    tests:['termcontrol/test/branch-disposition.test.mjs','termcontrol/test/parallel-worktree.test.mjs','termcontrol/test/team-close.test.mjs']},
  {id:'review-admission',step:'Archiving proven Review items',scope:'One exact unambiguous carried item with an implemented verifier recipe; unsupported items stay in Review.',
    fault:'Missing, stale, malformed or incomplete observations never become CLEAN or archive authority.',
    authority:'Only the fixed item verifier can issue in-process archival admission; no URL or editable JSON approval.',
    rollback:'node scripts/tf-release.mjs rollback --yes',
    detector:'Duplicate IDs, arbitrary proof paths, malformed scorecards and stale installed provenance are negative controls.',
    sunset:'Replaces regex proof-link acceptance and first-match item selection; retains the single canonical carried list.',
    tests:['termcontrol/test/proven-items.test.mjs','tests/proven-signals.test.mjs','tests/proven-status-observer.test.mjs','termcontrol/test/pane-sidecar-readers.test.mjs','termcontrol/test/carried-writers.test.mjs','termcontrol/test/proof-sweep-concurrency.test.mjs']},
  {id:'delivery-settlement',step:'Recognizing already saved deliveries',scope:'Exact bot-chat receiver, generation, source occurrence and durable send identity only.',
    fault:'Absent or ambiguous receipt remains unknown; terminal and legacy pending deliveries are never replayed or inferred absent.',
    authority:'Reads only the targeted receiver record; acceptance proves saved chat input, never model execution.',
    rollback:'node scripts/tf-release.mjs rollback --yes',
    detector:'Private crash after durable append, changed generation, unknown receiver and typed-only terminal cases are checked.',
    sunset:'Wires the existing settlement hook to receiver truth, replacing indefinite uncertainty only where an exact receipt exists.',
    tests:['termcontrol/test/automatic-bot-delivery.test.mjs','termcontrol/test/automatic-delivery-receipts.test.mjs','termcontrol/test/uncertain-delivery-local.test.mjs']},
  {id:'lost-result-watch',step:'Detecting a lost helper result',scope:'Read-only canonical pending dispatch obligations with fresh host admission facts and no current blocker.',
    fault:'Missing, stale or unreadable facts report unknown coverage; observed-only, cancelled, held and stale events never count as lost.',
    authority:'Only the existing deduplicated watcher alert; no replay, wake, provider launch or terminal mutation.',
    rollback:'node scripts/tf-release.mjs rollback --yes',
    detector:'Private sabotage proves a genuinely lost event alarms after persistence, while stop and stale controls stay quiet.',
    sunset:'Reuses the existing watcher settle/dedupe, replacing its missing helper-delivery signal rather than adding a second watcher.',
    tests:['termcontrol/test/link-check.test.mjs','termcontrol/test/health-watch.test.mjs','termcontrol/test/invariants.test.mjs']},
  {id:'terminal-result-continuity',step:'Keeping results with their original owner',scope:'Exact pane, provider lifetime, conversation, request and original report receiver; task progress and completion remain distinct.',
    fault:'Missing, stale, ambiguous or disconnected identity refuses agent input and unsupported wake promises; unverified reports cannot establish completion.',
    authority:'Observation grants no launch, resume, replay, close or activation authority; only the fixed report verifier and checked original-chat receipt admit the owed result.',
    rollback:'node scripts/tf-release.mjs rollback --yes',
    detector:'Private provider exit inside a living shell, replaced identities, pre-effect ownership, dispatch interruption, rejected delivery and opaque completion claims are negative controls; omitting a family invalidates admission.',
    sunset:'Replaces shell-only agent liveness, disconnected wake promises, effect-before-reservation and unchecked completion claims through existing ownership, dispatch and receipt paths.',
    tests:['tests/private-check-gate.test.mjs','tests/terminal-owner-browser.test.mjs','termcontrol/test/owner-exclusive-cli.test.mjs','termcontrol/test/owner-exclusive-launch-http.test.mjs','termcontrol/test/owner-exclusive-launch.test.mjs','termcontrol/test/completion-observation.test.mjs','termcontrol/test/helper-completion-observer.test.mjs','termcontrol/test/helper-completion-observer31.test.mjs','termcontrol/test/helper-completion-offline.test.mjs','termcontrol/test/owner-follow-completion.test.mjs','termcontrol/test/plan-completion.test.mjs','termcontrol/test/plan-progress-completion.test.mjs','termcontrol/test/native-plan-projection.test.mjs','termcontrol/test/liveness-projection.test.mjs','termcontrol/test/provider-presence.test.mjs','termcontrol/test/owner-report-intent.test.mjs','termcontrol/test/owner-report-dispatcher.test.mjs','termcontrol/test/owner-report-client.test.mjs','termcontrol/test/owner-report-server.test.mjs','termcontrol/test/agent-input-boundary.test.mjs','termcontrol/test/team-send-presence.test.mjs','termcontrol/test/owner-child-report-admission.test.mjs','termcontrol/test/owner-checked-report.test.mjs','termcontrol/test/closing-reply.test.mjs','termcontrol/test/owner-launch-source-locks.test.mjs','termcontrol/test/workspace-maintenance-locks.test.mjs','termcontrol/test/owner-launch-profile.test.mjs','termcontrol/test/owner-report-diagnostics.test.mjs','termcontrol/test/owner-report-diagnostics-ui.test.mjs','termcontrol/test/owner-report-recovery.test.mjs','termcontrol/test/progress-publication.test.mjs','termcontrol/test/progress-tick.test.mjs','termcontrol/test/bot-progress.test.mjs','termcontrol/test/bot-progress-server.test.mjs']},
  {id:'release-boundary',step:'Checking and undoing a release',scope:'One exact clean revision and isolated fake-provider checks before the chat bridge can be replaced.',
    fault:'Any missing row or failed check blocks shipment and preserves diagnostics; no success receipt is written.',
    authority:'Only the chat bridge release changes; PTY keeper replacement remains separately authorized.',
    rollback:'node scripts/tf-release.mjs rollback --yes',
    detector:'A clean source build preserves the existing live data directory and refuses missing data authority; a private rollback restores configured release and CLI links with a trapped service manager.',
    sunset:'Extends the existing private-check receipt and recipe; replaces the old recipe without safety admission, adds no parallel proof store.',
    tests:['tests/release-safety.test.mjs','tests/private-release-data.test.mjs','tests/private-release-rollback.test.mjs','tests/private-release-smoke.test.mjs','tests/private-check-output.test.mjs','tests/private-move-fixture.test.mjs','tests/private-scenario-isolation.test.mjs','tests/private-caller-isolation.test.mjs','tests/private-main-caller-isolation.test.mjs','tests/private-process-boundary.test.mjs','termcontrol/test/automation-drain.test.mjs','termcontrol/test/automation-drain-server.test.mjs','termcontrol/test/server-shutdown-admission.test.mjs','termcontrol/test/restart-safe-replies.test.mjs','termcontrol/test/ship-safe.test.mjs']},
];
export function releaseSafetyRecipe(rows = RELEASE_SAFETY_ROWS, tests = PRIVATE_CHECK_TESTS) {
  const fields=['id','step','scope','fault','authority','rollback','detector','sunset'];
  if (!Array.isArray(rows) || !rows.length || new Set(rows.map(row=>row?.id)).size!==rows.length
    || rows.some(row=>fields.some(key=>typeof row?.[key]!=='string'||!row[key].trim())
      || !Array.isArray(row.tests)||!row.tests.length||row.tests.some(file=>!tests.includes(file)))) return null;
  return {version:1,recipeSha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex'),checkedRows:rows.map(row=>row.id)};
}
// The gate runs only when the machine is not starved, and always gently (manager, 26 Nov). Load average is the wrong measure here:
// on 24 cores a load of 5-8 is an ordinary working day of IO wait. Pressure (PSI) says whether work actually waits: the gate refuses
// when CPU `some avg60` or IO `full avg60` is above these stored limits. Measured 26 Nov 18:10 on his ordinary day: CPU 0, IO 12-13.
export const GATE_PRESSURE = Object.freeze({ cpuSome: 25, ioFull: 30 });
export const GATE_NICE = 10;
/** The pressure averages over the last minute, from /proc/pressure; null where the kernel does not report them. */
export function readPressure(read = (f) => fs.readFileSync(f, 'utf8')) {
  const avg60 = (file, kind) => { try { const m = new RegExp(`^${kind} .*avg60=([0-9.]+)`, 'm').exec(read(file)); return m ? Number(m[1]) : null; } catch { return null; } };
  return { cpuSome: avg60('/proc/pressure/cpu', 'some'), ioFull: avg60('/proc/pressure/io', 'full') };
}
/** A plain refusal when the machine is too starved to run the gate, else null. */
export function pressureRefusal(p, limits = GATE_PRESSURE) {
  const over = [['CPU', p?.cpuSome, limits.cpuSome], ['disk', p?.ioFull, limits.ioFull]].filter(([, v, max]) => Number(v) > max);
  return over.length ? `The machine is too busy to run the gate (${over.map(([name, v, max]) => `${name} pressure ${Number(v).toFixed(1)}%, limit ${max}%`).join('; ')}). Nothing was run; try again when it is quieter.` : null;
}
/** The private send check's steps (scripts/private-send-check.mjs); a receipt with fewer did not run all of them. */
export const PRIVATE_SEND_STEPS = 13;
export const PRIVATE_CHECK_TESTS = [
  'scripts/model-choice-regression.test.mjs', 'scripts/helper-model-choice.test.mjs',
  'termcontrol/test/provider-context.test.mjs', 'termcontrol/test/provider-context-runtime.test.mjs', 'termcontrol/test/provider-switch-never-stuck.test.mjs',
  'termcontrol/test/bot-provider.test.mjs', 'termcontrol/test/bots.test.mjs', 'termcontrol/test/stale-pause-clears.test.mjs',
  'termcontrol/test/bot-state-stores.test.mjs', 'termcontrol/test/bot-stores-module.test.mjs', // S2.24: separate bot stores, one writer, atomic saves
  'termcontrol/test/usage-limits.test.mjs', 'termcontrol/test/claude-run-usage.test.mjs', 'termcontrol/test/usage-alerts.test.mjs',
  'termcontrol/test/wake-rules.test.mjs', 'termcontrol/test/launch-guard-honest.test.mjs', 'termcontrol/test/provider-state.test.mjs', 'termcontrol/test/limit-card.test.mjs', 'termcontrol/test/model-picker.test.mjs', 'termcontrol/test/move-needs-approval.test.mjs',
  'tests/provider-launch-policy.test.mjs', 'termcontrol/test/bot-caller.test.mjs', 'termcontrol/test/bot-caller-generation.test.mjs', 'termcontrol/test/bot-caller-session-binding.test.mjs', 'termcontrol/test/assignment-scope.test.mjs', 'termcontrol/test/owner-helper-return.test.mjs', 'termcontrol/test/busy-owner-follow.test.mjs',
  ...new Set(RELEASE_SAFETY_ROWS.flatMap(row=>row.tests)),
];

// The rehearsal gate is a ratchet (manager, 26 Nov): what was fixed stays at 0, and no other kind of failure may grow past the live
// release. Both counts are stored with the receipt. A kind joins REHEARSAL_ZERO when the piece that fixes it ships.
export const REHEARSAL_ZERO = ['crash', 'silent', 'answered-twice', 'out-of-order', 'slow-start', 'no-reply', 'stuck-result', 'error-row', 'waits-forever', 'unasked-work', 'stale-unmarked', 'false-working', 'repeated-status', 'unowed-send'];
export function rehearsalRatchetHolds(r) {
  if (!r || r.policy !== 'ratchet-v1' || typeof r.liveRelease !== 'string' || !r.head || !r.live || typeof r.head !== 'object' || typeof r.live !== 'object') return false;
  if (REHEARSAL_ZERO.some((k) => (r.head[k] || 0) !== 0)) return false;
  return Object.entries(r.head).every(([k, n]) => Number.isInteger(n) && n >= 0 && n <= (r.live[k] || 0));
}
export function wholeSuiteHolds(s) {
  if (!s || s.ok !== true || !Number.isInteger(s.tests) || s.tests <= 0) return false;
  try { return s.baselineSha256 === createHash('sha256').update(JSON.stringify(JSON.parse(fs.readFileSync(new URL('./suite-baseline.json', import.meta.url), 'utf8')))).digest('hex'); }
  catch { return false; }
}
export function validPrivateCheckReceipt(receipt, head) {
  if (!/^[0-9a-f]{40,64}$/.test(head || '') || receipt?.version !== 1 || receipt.kind !== 'termfleet-private-check'
    || receipt.head !== head || receipt.scope !== 'isolated-fake-provider' || !Number.isFinite(Date.parse(receipt.at))) return false;
  const safety=releaseSafetyRecipe();
  if (!safety || JSON.stringify(receipt.safety)!==JSON.stringify(safety)) return false;
  if (JSON.stringify(receipt.tests) !== JSON.stringify(PRIVATE_CHECK_TESTS) || receipt.unit?.exitCode !== 0 || typeof receipt.unit.stdout !== 'string') return false;
  const count = name => { const matches = [...receipt.unit.stdout.matchAll(new RegExp(`^# ${name} (\\d+)\\r?$`, 'gm'))]; return matches.length === 1 ? Number(matches[0][1]) : NaN; };
  const total = count('tests'), pass = count('pass'), fail = count('fail'), cancelled = count('cancelled'), skipped = count('skipped'), todo = count('todo');
  if (!(total > 0 && pass === total && fail === 0 && cancelled === 0 && skipped === 0 && todo === 0)) return false;
  if (!Array.isArray(receipt.moves) || receipt.moves.length !== PRIVATE_MOVE_BOTS.length) return false;
  // The real send into a terminal, privately (scripts/private-send-check.mjs).
  if (receipt.sendCheck?.exitCode !== 0 || !(receipt.sendCheck.steps >= PRIVATE_SEND_STEPS)) return false;
  // The whole suite against the stored list of known failures, as it is in this checkout.
  if (!wholeSuiteHolds(receipt.suite)) return false;
  // The real-use rehearsal (scripts/real-use-rehearsal.mjs), as a ratchet against the live release.
  if (!rehearsalRatchetHolds(receipt.rehearsal)) return false;
  return PRIVATE_MOVE_BOTS.every(botId => {
    const moves = receipt.moves.filter(move => move.botId === botId);
    if (moves.length !== 1 || moves[0].exitCode !== 0 || typeof moves[0].stdout !== 'string') return false;
    const out = moves[0].stdout;
    return out.includes(`Private move check passed on ${head.slice(0, 10)}.`)
      && PRIVATE_MOVE_STEPS.every(step => out.split('\n').includes(`ok   ${step}`));
  });
}

/** { ok } or { ok:false, files } — files are the protected ones changed since the live release. */
export function privateCheckDecision({ changedFiles, headSha, read = (f) => fs.readFileSync(f, 'utf8') }) {
  const files = touched(changedFiles);
  if (!files.length) return { ok: true, why: 'no protected files changed' };
  try {
    if (validPrivateCheckReceipt(JSON.parse(read(markerFile(headSha))), headSha)) return { ok: true, why: 'isolated private checks passed on this commit; live delivery remains unverified' };
  } catch { /* missing or malformed evidence fails closed */ }
  return { ok: false, files, reason: 'missing_or_invalid_private_receipt' };
}
