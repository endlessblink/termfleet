import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const KEEP = 200;
const file = (dir) => path.join(dir, 'prompts.jsonl');
/** Every prompt sent to a bot's model, newest 200 per bot (structural plan step 2: proves a prompt-builder rewrite identical on real turns). Never blocks a turn. */
export function recordPrompt(dir, { turnId, text, at = Date.now() }) {
  try {
    const rows = readPrompts(dir);
    rows.push({ at, turnId, sha256: crypto.createHash('sha256').update(String(text)).digest('hex'), text: String(text) });
    const tmp = `${file(dir)}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, rows.slice(-KEEP).map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
    fs.renameSync(tmp, file(dir));
  } catch { /* recording never blocks a turn */ }
}
export function readPrompts(dir) {
  try { return fs.readFileSync(file(dir), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}
