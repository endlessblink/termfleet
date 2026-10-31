// D101 part 3 (Noam 1 Nov: approved a second-model fix reviewer, "easily reversible", "and not block anything").
// ADVISORY only: after a ship, a different model (GPT through codex) reads the recorded cause and the change and says whether the
// cause is the root cause. It runs detached after the ship, has a hard time limit, never changes an exit code and never blocks.
// Switch it off: TERMFLEET_FIX_REVIEW=off, or create ~/.config/termfleet/fix-review.off (delete the file to turn it back on).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const reviewDir = () => process.env.TF_FIX_REVIEW_DIR || path.join(os.homedir(), '.local/share/termfleet/fix-reviews');
export const offFile = () => process.env.TF_FIX_REVIEW_OFF_FILE || path.join(os.homedir(), '.config/termfleet/fix-review.off');
export const reviewEnabled = () => process.env.TERMFLEET_FIX_REVIEW !== 'off' && !fs.existsSync(offFile());

export function reviewPrompt({ cause, diff }) {
  return [
    'You are an independent reviewer of a code change. Be strict and brief. Do not edit anything.',
    'The author states this ROOT CAUSE (the rule or assumption that produced the failure) and the rule the change replaces.',
    `Cause: ${cause?.rule || '(none recorded)'}`,
    `Change: ${cause?.change || '(none recorded)'}`,
    `Regression test named: ${cause?.test || '(none)'}`,
    'Question: does the diff change the rule that caused the failure, or does it only add something beside the broken rule (a relay, a fallback list, a special case for one input, a retry, a message)?',
    'Answer with exactly one final line: VERDICT: root | beside | unclear — then one short sentence of reason on the next line.',
    '--- DIFF (code only, truncated) ---',
    String(diff || '').slice(0, 40_000),
  ].join('\n');
}

/** Pure: reads the model's text and returns { verdict, reason }. Anything unclear is "unclear", never a pass. */
export function parseVerdict(text) {
  const m = /VERDICT:\s*(root|beside|unclear)\b[^\n]*\n?([^\n]*)/i.exec(String(text || ''));
  return m ? { verdict: m[1].toLowerCase(), reason: m[2].trim().slice(0, 300) } : { verdict: 'unclear', reason: 'no verdict line in the answer' };
}

export function recordReview(sha, result, dir = reviewDir()) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${sha}.json`), JSON.stringify({ sha, at: new Date().toISOString(), ...result }));
}
