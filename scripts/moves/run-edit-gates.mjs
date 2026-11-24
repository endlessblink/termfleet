#!/usr/bin/env node
// Runs the edit-time gates by hand for files a move script will write, with the payload the app would send.
// usage: node scripts/moves/run-edit-gates.mjs <session-id> <transcript> <file>...
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const [session, transcript, ...files] = process.argv.slice(2);
const settings = JSON.parse(readFileSync(`${homedir()}/.claude/settings.json`, 'utf8'));
let bad = 0;
for (const file of files) {
  const payload = JSON.stringify({ session_id: session, transcript_path: transcript, cwd: process.cwd(), hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: file, content: readFileSync(file, 'utf8') } });
  console.log(`== ${file}`);
  for (const group of settings.hooks.PreToolUse) {
    if (!group.matcher || group.matcher === '*' || !new RegExp(`^(${group.matcher})$`).test('Write')) continue; // gates written for edits
    for (const hook of group.hooks) {
      const r = spawnSync('/bin/bash', ['-c', hook.command], { input: payload, encoding: 'utf8', timeout: 30000 });
      if (r.status !== 0) bad++;
      console.log(`  exit ${r.status}  ${hook.command.replace(/.*\//, '').replace(/"/g, '')}${r.stdout ? `\n    out: ${r.stdout.trim().slice(0, 400)}` : ''}${r.stderr ? `\n    err: ${r.stderr.trim().slice(0, 600)}` : ''}`);
    }
  }
}
console.log(bad ? `${bad} gate(s) refused` : 'every gate allowed the edit');
process.exit(bad ? 1 : 0);
