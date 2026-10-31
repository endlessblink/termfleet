#!/usr/bin/env node
// termfleet-plan <id>                      name the plan task you are working on (unlocks code edits in the repo)
// termfleet-plan list                      open Slice 1 tasks and approved exceptions
// termfleet-plan cause "<rule that produced the failure>" "<rule this change replaces>" [--test <regression test file>]   record the root cause (no-patch gate)
// termfleet-plan exception "<what>" --req R-123   record work Noam asked for that is not in the plan
import { writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { setCause } from './lib/no-patch.mjs';
import { addException, exceptions, openTasks, readActive, setActive } from './lib/plan-gate.mjs';

const [command, ...rest] = process.argv.slice(2);
const out = (text) => process.stdout.write(text + '\n');
if (!command || command === 'list') {
  const active = readActive();
  out(`Active: ${active ? `${active.id} ${active.text}` : 'none'}`);
  out('Open Slice 1 tasks:');
  for (const t of openTasks()) out(`  ${t.id} ${t.text}`);
  out('Approved exceptions:');
  for (const e of exceptions()) out(`  ${e.id} ${e.text} (Noam ${e.request})`);
} else if (command === 'pause' || command === 'resume') {
  // D91: the one honest way to stop while tasks are open: a real question waits on Noam.
  const file = process.env.TERMFLEET_PLAN_PAUSE || `${process.env.HOME}/.local/share/termfleet/plan-pause.json`;
  if (command === 'resume') { try { unlinkSync(file); } catch { /* none */ } out('Plan driver resumed.'); }
  else { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify({ at: Date.now(), reason: rest.join(' ') || 'a question waits on Noam' })); out('Plan driver paused until Noam answers (max 6 hours).'); }
} else if (command === 'cause') {
  const active = readActive();
  const t = rest.indexOf('--test');
  const result = setCause({ task: active?.id, rule: rest[0], change: rest[1], test: t < 0 ? null : rest[t + 1] });
  if (!result.ok) { process.stderr.write(result.error + '\n'); process.exit(1); }
  out(`Root cause recorded for ${active.id}.`);
} else if (command === 'exception') {
  const at = rest.indexOf('--req');
  const result = addException(rest.slice(0, at < 0 ? rest.length : at).join(' '), at < 0 ? '' : rest[at + 1]);
  if (!result.ok) { process.stderr.write(result.error + '\n'); process.exit(1); }
  const set = setActive(result.id);
  out(`${result.id} recorded${set.ok ? ' and now active' : ''}.`);
} else {
  const result = setActive(command);
  if (!result.ok) { process.stderr.write(result.error + '\n'); process.exit(1); }
  out(`Working on ${command}: ${result.task.text}`);
}
