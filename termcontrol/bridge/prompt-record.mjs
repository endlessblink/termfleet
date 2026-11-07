import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const KEEP = 200;
const file = (dir) => path.join(dir, 'prompts.jsonl');
/** Every prompt sent to a bot's model, newest 200 per bot (structural plan step 2: proves a prompt-builder rewrite identical on real turns). Never blocks a turn. */
export function recordPrompt(dir, { turnId, text, at = Date.now(), sections = undefined, extras = undefined }) {
  try {
    const rows = readPrompts(dir);
    rows.push({ at, turnId, sha256: crypto.createHash('sha256').update(String(text)).digest('hex'), text: String(text),
      // S2.22: where each named section starts in `text`, and the separately sent memory card and handover, so a rewritten builder can be replayed on the same inputs.
      ...(Array.isArray(sections) ? { sections } : {}), ...(extras ? { extras } : {}) });
    const tmp = `${file(dir)}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, rows.slice(-KEEP).map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
    fs.renameSync(tmp, file(dir));
  } catch { /* recording never blocks a turn */ }
}
export function readPrompts(dir) {
  try { return fs.readFileSync(file(dir), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}

/** S2.23: a reply to a new real request that should have carried the done-when block and did not. Counted, never blocks or shows anything. */
export function recordMissingBlock(dir, { turnId, block = 'done-when', at = Date.now() }) {
  try { fs.appendFileSync(path.join(dir, 'missing-block.jsonl'), JSON.stringify({ at, turnId: turnId || null, block }) + '\n', { mode: 0o600 }); } catch { /* counting never blocks a turn */ }
}
export function readMissingBlocks(dir) {
  try { return fs.readFileSync(path.join(dir, 'missing-block.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}
