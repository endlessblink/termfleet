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

/** { ok } or { ok:false, files } — files are the protected ones changed since the live release. */
export function privateCheckDecision({ changedFiles, headSha, exists = (f) => fs.existsSync(f) }) {
  const files = touched(changedFiles);
  if (!files.length) return { ok: true, why: 'no protected files changed' };
  if (exists(markerFile(headSha))) return { ok: true, why: 'private check passed on this commit' };
  return { ok: false, files };
}
