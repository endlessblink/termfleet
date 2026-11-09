import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// S2.82 (Noam R-25641, 9 Nov): a /goal written for the Freelance Desk was set in a TermFleet session. Nothing there could
// ever satisfy it, so the built-in goal checker blocked every turn end. The cause is the goal being set in the wrong
// project, so the prompt gate refuses a goal that names another project than the session's own.
const load = async () => { const mod = await import('../../scripts/termfleet-goal-scope-gate.mjs').catch(() => null); assert.ok(mod?.decideGoalScope, 'the goal scope gate exists'); return mod; };
const TERMFLEET = '/media/endlessblink/data/my-projects/ai-development/devops/termfleet';
const DESK = '/media/endlessblink/data/my-projects/ai-development/bots+automation/freelance-desk';
const DESK_GOAL = '/goal Redesign lane, every item live in the Desk and checked on the served page: dock the chat panel. End with: "In the live Desk: YES/NO ..."';

test('a goal that names the Desk is refused in a TermFleet session, and allowed in the Desk', async () => {
  const { decideGoalScope } = await load();
  const refused = decideGoalScope({ prompt: DESK_GOAL, cwd: TERMFLEET });
  assert.equal(refused.ok, false);
  assert.match(refused.message, /Freelance Desk/);
  assert.match(refused.message, /TermFleet/);
  assert.equal(decideGoalScope({ prompt: DESK_GOAL, cwd: DESK }).ok, true);
});

test('a goal for the session\'s own project, and ordinary prompts, pass', async () => {
  const { decideGoalScope } = await load();
  assert.equal(decideGoalScope({ prompt: '/goal TermFleet: finish the Reliability lane. End with: "Live version: ..."', cwd: TERMFLEET }).ok, true);
  assert.equal(decideGoalScope({ prompt: 'what is the status of the Desk release?', cwd: TERMFLEET }).ok, true);
  assert.equal(decideGoalScope({ prompt: '/goal clear', cwd: TERMFLEET }).ok, true);
  assert.equal(decideGoalScope({ prompt: '/goal finish the work', cwd: '/tmp/unknown-project' }).ok, true);
});

test('the gate is registered on every prompt in the user settings', () => {
  const settings = JSON.parse(fs.readFileSync(`${process.env.HOME}/.claude/settings.json`, 'utf8'));
  const commands = (settings.hooks?.UserPromptSubmit || []).flatMap((entry) => (entry.hooks || []).map((hook) => hook.command || ''));
  assert.ok(commands.some((c) => c.includes('termfleet-goal-scope-gate.mjs')), 'registered');
});
