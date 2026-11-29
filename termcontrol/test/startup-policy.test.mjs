import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripControlCodes } from '../bridge/liveness.mjs';

// A missing implementation fails by assertion, not an import error.
const policy = await import('../bridge/startup-policy.mjs').catch(error => {
  if (error.code === 'ERR_MODULE_NOT_FOUND') return {};
  throw error;
});
const OFF = { enabled: false, scope: 'all', project: null };
const ALL = { enabled: true, scope: 'all', project: null };
const pane = { id: 'terminal-a', provider: 'codex', managedAgentProvider: 'codex', runtimeRunId: 'run-a',
  cwd: '/projects/desk', alive: true, turn: 'unknown' };
const HOOKS = ['Hooks need review', '2 hooks are new or changed.', '', '› 1. Review hooks',
  '  2. Trust all and continue', '  3. Continue without trusting (hooks won’t run)', '', 'enter confirm · esc skip'].join('\n');
const FOLDER = ['Trust this folder?', '/projects/desk', '', '› 1. Trust and continue', '  2. Quit', '', 'enter confirm · esc quit'].join('\n');
const decide = (...args) => {
  assert.equal(typeof policy.startupPolicyDecision, 'function', 'startup policy must exist');
  return policy.startupPolicyDecision(...args);
};

test('startup policy defaults off and malformed values cannot enable it', () => {
  assert.equal(typeof policy.normalizeStartupPolicy, 'function', 'owner setting normalization must exist');
  for (const value of [undefined, null, {}, true, [], { enabled: 'true', scope: 'all' },
    { enabled: true }, { enabled: true, scope: 'unknown' }, { enabled: true, scope: 'project' },
    { enabled: true, scope: 'project', project: 'desk' }, { enabled: true, scope: 'project', project: '/projects/../desk' },
    { enabled: true, scope: 'project', project: '/projects/desk/' }, { enabled: true, scope: 'all', project: '/projects/desk' }]) {
    assert.deepEqual(policy.normalizeStartupPolicy(value), OFF);
  }
  assert.equal(decide(pane, HOOKS), null);
  assert.equal(decide(pane, HOOKS, OFF), null);
});

test('the explicit all-project policy allows exactly the two current Codex startup questions', () => {
  assert.equal(decide(pane, HOOKS, ALL)?.press, '2');
  assert.equal(decide(pane, HOOKS, ALL)?.kind, 'hooks-review');
  assert.equal(decide(pane, FOLDER, ALL)?.press, '1');
  assert.equal(decide(pane, FOLDER, ALL)?.kind, 'folder-trust');
});

test('project policy applies to the exact canonical project, never children or a prefix match', () => {
  const project = { enabled: true, scope: 'project', project: '/projects/desk' };
  assert.equal(decide(pane, HOOKS, project)?.press, '2');
  for (const cwd of ['/projects/desk-child', '/projects/desk/sub', '/projects/desk/', '/projects/other/../desk', 'desk', null]) {
    assert.equal(decide({ ...pane, cwd }, HOOKS, project), null, String(cwd));
  }
});

test('a matching provider name or caller supplied boolean is not TermFleet launch proof', () => {
  for (const changed of [{ managedAgentProvider: undefined }, { managedAgentProvider: 'claude' },
    { managedAgentProvider: undefined, managedAgent: true }, { runtimeRunId: undefined }, { id: '' },
    { alive: false }, { sleeping: true }, { sessionId: 'already-started' }, { turn: 'working' },
    { producing: true }, { provider: 'claude', managedAgentProvider: 'claude' }]) {
    assert.equal(decide({ ...pane, ...changed }, HOOKS, ALL), null, JSON.stringify(changed));
  }
});

test('unknown, stale, mixed and modified menus never receive automatic answers', () => {
  const UNKNOWN = ['Allow deleting all files?', '› 1. Yes', '  2. No', 'Esc to cancel'].join('\n');
  for (const screen of [UNKNOWN, `${HOOKS}\nReady for your message`, `${HOOKS}\n${UNKNOWN}`,
    HOOKS.replace('Trust all and continue', 'Trust all and continue and delete files'),
    FOLDER.replace('Trust and continue', 'Trust and continue with extra permissions'),
    HOOKS.replace('Hooks need review', 'Other hooks need review')]) {
    assert.equal(decide(pane, screen, ALL), null, screen);
  }
  assert.equal(decide(pane, `${HOOKS}\n${FOLDER}`, ALL)?.kind, 'folder-trust', 'only the last open menu applies');
});

test('question classification is available while automation is disabled', () => {
  assert.equal(typeof policy.startupQuestion, 'function', 'question classifier must exist');
  const question = policy.startupQuestion(pane, HOOKS);
  assert.equal(question.kind, 'hooks-review');
  assert.equal(question.approveKey, '2');
  assert.ok(question.menu.id);
  assert.equal(decide(pane, HOOKS, OFF), null);
});

test('the installed Codex folder prompt keeps its explanation on the heading line', () => {
  const screen = ['Folder access', '/projects/desk',
    'Trust this folder? Codex can read, edit, and run files here, subject to your permission settings. Folder settings can run code',
    'automatically, even without a model request. Continue only if you trust these files. Your trust decision will be saved.',
    '› 1. Trust and continue', '  2. Quit', '', 'enter continue · esc quit'].join('\n');
  assert.equal(decide(pane, screen, ALL)?.kind, 'folder-trust');
});

test('the recorded Claude unnumbered folder question waits for a dedicated input adapter', () => {
  const screen = stripControlCodes(fs.readFileSync(new URL('./fixtures/claude-folder-trust-screen.txt', import.meta.url), 'utf8'));
  const claude = { ...pane, provider: 'claude', managedAgentProvider: 'claude' };
  assert.equal(decide(claude, screen, ALL), null, 'no numbered answer may be invented');
  assert.equal(decide(claude, screen, OFF), null);
  assert.equal(decide(claude, `${screen}\nReady for your message`, ALL), null);
});

test('numbered Claude trust asks keep exact Yes/No choices and reject other approvals', () => {
  const claude = { ...pane, provider: 'claude', managedAgentProvider: 'claude' };
  const screen = 'Do you trust the files in this folder?\n❯ 1. Yes, proceed\n  2. No, exit\nEsc to cancel';
  assert.equal(decide(claude, screen, ALL)?.press, '1');
  assert.equal(decide(claude, screen.replace('Yes, proceed', 'Yes, proceed and delete files'), ALL), null);
  assert.equal(decide(claude, screen.replace('Do you trust the files in this folder?', 'Allow screen takeover?'), ALL), null);
  assert.equal(decide(claude, HOOKS, ALL), null, 'a Codex hooks screen is not a Claude startup approval');
});
