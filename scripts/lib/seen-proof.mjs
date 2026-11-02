import fs from 'node:fs';
import path from 'node:path';

/** The real event is in the chat record after `since`, and (when asked) the bot answered after it. Pure; rows are chat.jsonl rows. */
export function checkSeen({ rows, expects, since, needReply = true }) {
  const list = (rows || []).filter((r) => Number(r.at) >= since);
  const matched = []; let missing = [];
  for (const e of expects || []) { const hit = list.find((r) => String(r.text || '').includes(e)); if (hit) matched.push({ expect: e, at: hit.at }); else missing.push(e); }
  const first = Math.min(...matched.map((m) => m.at), Infinity);
  const replied = !needReply || list.some((r) => r.role === 'bot' && Number(r.at) > first);
  const passed = Boolean((expects || []).length) && !missing.length && replied;
  return { passed, matched, missing, replied };
}

/** Why a done/ready mark is refused for lack of a real-chat proof, or null. The proof is a seen-*.json written by scripts/seen-proof.mjs. */
export function seenProofProblem(evidence, { now = Date.now(), maxAgeMs = 6 * 3600_000 } = {}) {
  const m = /(\/\S*seen-[^\s]*\.json)/.exec(String(evidence || ''));
  if (!m) return 'is a rebuild item: done/ready needs a seen-proof from Noam\'s real chat (node scripts/seen-proof.mjs --bot <id> --expect "<text on his chat>" --since <time>); tests and screenshots alone never count';
  let proof; try { proof = JSON.parse(fs.readFileSync(m[1], 'utf8')); } catch { return 'names a seen-proof file that cannot be read'; }
  if (!proof.passed) return 'has a seen-proof that did NOT pass: the event is not on his real chat yet';
  if (!Number.isFinite(proof.at) || now - proof.at > maxAgeMs) return 'has an old seen-proof: take a fresh one from his real chat';
  return null;
}
