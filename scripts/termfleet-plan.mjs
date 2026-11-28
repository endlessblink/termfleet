#!/usr/bin/env node
// termfleet-plan <id>                      name the plan task you are working on (unlocks code edits in the repo)
// termfleet-plan list                      open Slice 1 tasks and approved exceptions
// termfleet-plan cause "<rule that produced the failure>" "<rule this change replaces>" [--test <regression test file>]   record the root cause (no-patch gate)
// termfleet-plan exception "<what>" --req R-123   record work Noam asked for that is not in the plan
import { writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { setCause, readCause } from './lib/no-patch.mjs';
import { registerCauseRepair, recordCanonicalTranscriptIntake } from './lib/reliability-intake.mjs';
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
  const reqFlag = rest.indexOf('--req');
  const requestId = reqFlag >= 0 ? rest[reqFlag + 1] : exceptions().find(task => task.id === active.id)?.request;
  let scope = registerCauseRepair({ task: active.id, cause: readCause(), requestId });
  if (!scope.registered && reqFlag >= 0 && requestId) {
    const { loadLedger } = await import('../termcontrol/bridge/requirements.mjs');
    const item=loadLedger().items.get(requestId);
    const intake=recordCanonicalTranscriptIntake({item,repo:process.cwd()});
    if(intake) scope=registerCauseRepair({task:active.id,cause:readCause(),requestId},{env:{...process.env,CODEX_THREAD_ID:intake.sessionId}});
  }
  out(scope.registered ? `Repair completion scope registered for ${scope.requestId}. Delivered proof remains unverified.` : `Repair completion scope unverified: ${scope.gap}.`);
} else if (command === 'design-approved') {
  // Noam's own verified words approving a mockup unlock visible changes to the app screens for 24 hours (design gate).
  const file = rest[0], w = rest.indexOf('--owner-words'), words = w < 0 ? '' : rest[w + 1];
  const { existsSync: ex, mkdirSync: mk, writeFileSync: wf } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const { APPROVAL } = await import('./lib/design-gate.mjs');
  if (!file || !ex(file)) { process.stderr.write('Name the mockup file you showed him.\n'); process.exit(1); }
  const { ledgerHasRequest } = await import('./lib/design-gate.mjs');
  if (/^R-\d+$/.test(words)) {
    if (!ledgerHasRequest(words)) { process.stderr.write(`${words} is not one of Noam's recorded requests.\n`); process.exit(1); }
    // R-35696: a press on a question card counts only for the mockup that card names, and only when the option approves.
    const { cardApproval } = await import('./lib/design-gate.mjs');
    const card = cardApproval(words, (await import('node:path')).resolve(file));
    if (!card.ok && !/is not a press on a question card/.test(card.why || '')) { process.stderr.write(`${card.why}.\n`); process.exit(1); }
  } else {
    if (!/^[0-9a-f]{6,}$/.test(words)) { process.stderr.write('Give the id of his own words: --owner-words <id> (termfleet-team verify lists them) or his request id R-<n>.\n'); process.exit(1); }
    const v = spawnSync('termfleet-team', ['verify', words], { encoding: 'utf8' });
    if (!/genuine/i.test(`${v.stdout}${v.stderr}`)) { process.stderr.write('Those words are not verified as Noam\'s own.\n'); process.exit(1); }
  }
  mk(dirname(APPROVAL), { recursive: true }); wf(APPROVAL, JSON.stringify({ mockup: file, words, at: Date.now() }));
  out('Mockup approval recorded for 24 hours.');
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
  try { const { assignInWatchpost } = await import('./lib/watchpost-assign.mjs'); await assignInWatchpost({ taskId: command }); } catch { /* Watchpost is optional */ }
}
