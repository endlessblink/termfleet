#!/usr/bin/env node
// Stop hook (Claude Code), S2.36. Noam 2 Nov: "do we need a gate that will force you to actually validate what you say?"
// A result may be stated in the final message only if THIS turn produced its proof in a tool result. Anything not proven must be said as "not verified" with the gap named.
// Off (emergency only): TERMFLEET_CLAIM_GATE=off.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stopGuard } from './lib/stop-loop-guard.mjs';

// A sentence that says something is NOT done, still open or unproven is honest and never blocked.
const NEGATION = /\b(not|no|never|nothing|n't|yet|still|unproven|unverified|until|waiting|owed|open|to do|next|will|would|should|if|once|when|before|plan|draft|tested but|earlier|previously|already|as of|at \d\d:\d\d|on \d\d? Nov)\b|n’t/i;

// claim -> the proof that must be in this turn's tool output
export const RULES = [
  { name: 'live / shipped', claim: /\b(is|are|now|went|goes)\s+live\b|\bshipped\b|\bin production\b|\bis deployed\b/i, proof: /Live: \S*releases\/unify|Shipped\.|\bTermControl service:?\s*active\b|^active$/m, need: 'the ship output ("Live: ...") and a service check after it' },
  { name: 'tests pass', claim: /\b(\d+|all|every)\b[^.]{0,40}\b(tests?|checks?|cases?)\b[^.]{0,30}\bpass(es|ed)?\b|\btests? pass(es|ed)?\b|\bpass(es|ed)? (all|every)\b/i, proof: /# pass \d+|\bpass \d+\b|✔|\bok \d+ -/m, need: 'the test output ("# pass N")' },
  { name: 'fixed / done / works', claim: /\b(is|are|now|been)\s+(fixed|done|working|resolved|proven|solved)\b(?!\s+(on|to|with|through|towards|in|for)\b)|\bworks now\b|\bfixed it\b/i, proof: /SEEN on the real chat|Marked R-\d+ (ready|done)|real chat proof|seen-\d{4}/, need: 'a proof read from his real chat (scripts/seen-proof.mjs)' },
  // 7 Nov: the NEGATION filter skips any sentence with "nothing"/"no", so "nothing was deleted" was never checked. This rule is exempt from it (noNegationBypass is the reverse: `checkNegated`).
  { name: 'nothing deleted / lost', checkNegated: true, claim: /\b(nothing|no (data|files?|items?|rows?|records?|tasks?))\b[^.]{0,40}\b(was|were|is|got|been|has been|have been)?\s*(deleted|lost|removed|erased|dropped)\b/i, proof: /\barchive[^\n]*\b(\d+\s+(lines?|rows?|items?|bytes|entries)|sha256)|\b(read back|read-back)\b[^\n]*\b\d+\b/i, need: 'the archive or file read back in this turn (its count or digest)' },
  { name: 'matches / identical', claim: /\b(matches|matched|identical|same as|equals|in step with)\b/i, proof: /SAME true|identical|matches the database|plan file matches|\b0 added\b|adds? 0\b|=== /i, need: 'the comparison output' },
];

const sentences = (text) => String(text || '').replace(/```[\s\S]*?```/g, ' ').split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

/** Pure: which stated results lack their proof in this turn's tool text? */
export function decideClaims({ text, toolText = '' }) {
  if (process.env.TERMFLEET_CLAIM_GATE === 'off') return { ok: true };
  const missing = [];
  for (const s of sentences(text)) {
    // A rule marked checkNegated ignores the general negation words, but an explicit "not verified" still passes.
    const negated = NEGATION.test(s), honest = /\b(not|never|n't)\s+(yet\s+|been\s+)?(verified|verify|confirmed|proven|checked)\b|\bunverified\b|\bunproven\b|\bcannot confirm\b/i.test(s);
    for (const rule of RULES) if ((rule.checkNegated ? !honest : !negated) && rule.claim.test(s) && !((rule.name === 'fixed / done / works' && /\b(with|by|in|via)\s+(a |the |its )?tests?\b|\btested\b/i.test(s)) ? /# pass \d+/.test(toolText) : rule.proof.test(toolText))) missing.push({ rule: rule.name, sentence: s.slice(0, 160), need: rule.need });
  }
  if (!missing.length) return { ok: true };
  const list = missing.map((m) => `- "${m.sentence}" (${m.rule}) needs ${m.need} from THIS turn`).join('\n');
  return { ok: false, missing, message: `Claim gate (S2.36): your final message states results that this turn did not prove:\n${list}\nRun the proof now, or rewrite each as "not verified" and name the gap. Noam: "do we need a gate that will force you to actually validate what you say?"` };
}

/** The tool output of the current turn: everything after the last real user message. */
export function currentTurnToolText(transcript) {
  const rows = String(transcript || '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  let start = 0;
  rows.forEach((o, i) => { if (o.type === 'user' && typeof o.message?.content === 'string' || (o.type === 'user' && Array.isArray(o.message?.content) && o.message.content.some((b) => b?.type === 'text') && !o.message.content.some((b) => b?.type === 'tool_result'))) start = i; });
  const out = [];
  for (const o of rows.slice(start)) {
    const c = o.message?.content;
    if (o.type === 'user' && Array.isArray(c)) for (const b of c) if (b?.type === 'tool_result') out.push(typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((x) => x?.text || '').join('\n') : '');
  }
  return out.join('\n');
}

function lastAssistantText(transcript) {
  const lines = String(transcript || '').split('\n').filter(Boolean).reverse();
  for (const line of lines) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.type !== 'assistant') continue;
    const c = o.message?.content;
    const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') : '';
    if (text.trim()) return text;
  }
  return '';
}

const startedAsCommand = (() => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (startedAsCommand) {
  let payload = {}; try { payload = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
  let transcript = ''; try { transcript = readFileSync(payload.transcript_path, 'utf8'); } catch { process.exit(0); }
  const r = decideClaims({ text: lastAssistantText(transcript), toolText: currentTurnToolText(transcript) });
  if (!r.ok && stopGuard({ session: payload.session_id, gate: 'claim-gate', reason: r.message }).block) { process.stderr.write(r.message + '\n'); process.exit(2); }
}
