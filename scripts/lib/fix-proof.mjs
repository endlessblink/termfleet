// D101 part 2 (Noam 1 Nov: "make it as reliable as possible"; research: phase-gated debugging, reproduce-first, fail-before/pass-after).
// A code change ships only when a named regression test FAILS on the live version and PASSES on the new one. verify-fix.mjs records the marker.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CODE = [
  /^termcontrol\/(bridge|trial-control|core|runner|trial-chat)\/[^/]+\.(mjs|tsx?)$/,
  /^termcontrol\/app\/[^/]+\.(mjs|html)$/,
  /^scripts\/(lib\/)?[^/]+\.mjs$/,
];
const TESTISH = /(^|\/)(test|tests)\/|\.test\.(mjs|ts)$|\.spec\.ts$/;
export const markerDir = () => process.env.TF_FIX_PROOF_DIR || path.join(os.homedir(), '.local/share/termfleet/fix-proofs');
export const markerFile = (sha) => path.join(markerDir(), `${sha}.fix.json`);
export const codeTouched = (files) => (files || []).filter((f) => CODE.some((re) => re.test(f)) && !TESTISH.test(f));
export const isTestFile = (f) => TESTISH.test(f) && /\.(mjs|ts)$/.test(f);

export function fixProofDecision({ changedFiles, headSha, exists = (f) => fs.existsSync(f) }) {
  if (process.env.TERMFLEET_FIX_PROOF === 'off') return { ok: true, why: 'off' };
  const files = codeTouched(changedFiles);
  if (!files.length) return { ok: true, why: 'no code changed' };
  if (exists(markerFile(headSha))) return { ok: true, why: 'a regression test failed before and passes now' };
  return { ok: false, files };
}
