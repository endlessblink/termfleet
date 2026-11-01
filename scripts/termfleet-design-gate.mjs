#!/usr/bin/env node
// Claude Code hook. `--pre` (PreToolUse): refuse design changes without the Impeccable skill. `--post` (PostToolUse on Skill): record that it was loaded.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { designDecision, recordSkill } from './lib/design-gate.mjs';

const startedAsCommand = (() => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (startedAsCommand) {
  let payload = {}; try { payload = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
  if (process.argv.includes('--post')) { recordSkill(payload); process.exit(0); }
  const r = designDecision(payload);
  if (!r.allow) { process.stderr.write(r.message + '\n'); process.exit(2); }
}
