// D97 (Noam 31 Oct): a change that touches Claude/provider switching or moves a bot between chat bases is shipped only
// after a private end-to-end check passed on that exact commit. The check writes a marker; the release script reads it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PROTECTED = [
  /^termcontrol\/bridge\/(bots|provider-context|usage-limits|usage-alerts|trial-list|bot-events|wake-rules)\.mjs$/,
  /^scripts\/lib\/provider-launch-policy\.mjs$/,
  /^termcontrol\/trial-control\//,
  /^termcontrol\/trial-chat\//,
];
export const markerDir = () => process.env.TF_PRIVATE_CHECK_DIR || path.join(os.homedir(), '.local/share/termfleet/private-checks');
export const markerFile = (sha) => path.join(markerDir(), `${sha}.json`);
export const touched = (files) => (files || []).filter((f) => PROTECTED.some((re) => re.test(f)));
export const PRIVATE_MOVE_BOTS = ['92e6640f5c55', '6986898abbcb'];
export const PRIVATE_CHECK_TESTS = [
  'termcontrol/test/provider-context.test.mjs', 'termcontrol/test/provider-context-runtime.test.mjs', 'termcontrol/test/provider-switch-never-stuck.test.mjs',
  'termcontrol/test/bot-provider.test.mjs', 'termcontrol/test/bots.test.mjs', 'termcontrol/test/stale-pause-clears.test.mjs',
  'termcontrol/test/usage-limits.test.mjs', 'termcontrol/test/claude-run-usage.test.mjs', 'termcontrol/test/usage-alerts.test.mjs',
  'termcontrol/test/wake-rules.test.mjs', 'termcontrol/test/launch-guard-honest.test.mjs', 'termcontrol/test/provider-state.test.mjs', 'termcontrol/test/limit-card.test.mjs', 'termcontrol/test/model-picker.test.mjs', 'termcontrol/test/new-base-bot-in-list.test.mjs',
  'tests/provider-launch-policy.test.mjs', 'termcontrol/test/bot-caller.test.mjs', 'termcontrol/test/bot-caller-generation.test.mjs', 'termcontrol/test/bot-caller-session-binding.test.mjs', 'termcontrol/test/assignment-scope.test.mjs', 'termcontrol/test/owner-helper-return.test.mjs', 'termcontrol/test/busy-owner-follow.test.mjs',
];

export function validPrivateCheckReceipt(receipt, head) {
  if (!/^[0-9a-f]{40,64}$/.test(head || '') || receipt?.version !== 1 || receipt.kind !== 'termfleet-private-check'
    || receipt.head !== head || receipt.scope !== 'isolated-fake-provider' || !Number.isFinite(Date.parse(receipt.at))) return false;
  if (JSON.stringify(receipt.tests) !== JSON.stringify(PRIVATE_CHECK_TESTS) || receipt.unit?.exitCode !== 0 || typeof receipt.unit.stdout !== 'string') return false;
  const count = name => { const matches = [...receipt.unit.stdout.matchAll(new RegExp(`^# ${name} (\\d+)\\r?$`, 'gm'))]; return matches.length === 1 ? Number(matches[0][1]) : NaN; };
  const total = count('tests'), pass = count('pass'), fail = count('fail'), cancelled = count('cancelled'), skipped = count('skipped'), todo = count('todo');
  if (!(total > 0 && pass > 0 && fail === 0 && cancelled === 0 && todo === 0 && pass + skipped === total)) return false;
  if (!Array.isArray(receipt.moves) || receipt.moves.length !== PRIVATE_MOVE_BOTS.length) return false;
  return PRIVATE_MOVE_BOTS.every(botId => {
    const moves = receipt.moves.filter(move => move.botId === botId);
    if (moves.length !== 1 || moves[0].exitCode !== 0 || typeof moves[0].stdout !== 'string') return false;
    const out = moves[0].stdout;
    return out.includes(`Private move check passed on ${head.slice(0, 10)}.`)
      && ['a sent message gets the (fake) answer on the new screen', 'at desktop width the moved bot also opens the new screen', 'switch off returns the old chat', 'no page errors'].every(step => out.split('\n').includes(`ok   ${step}`));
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
