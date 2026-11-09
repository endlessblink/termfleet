import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// Loaded inside the tests so that on the old code a missing module fails by assertion, not by a crash.
const load = async () => { const mod = await import('../bridge/unasked-terminals.mjs').catch(() => null); assert.ok(mod, 'the audit module exists'); return mod.auditUnaskedTerminals; };

// S2.76 (Noam R-25604, 9 Nov: "there is a dead terminal I never asked for"): a terminal an agent or a test started
// with nobody on record as its owner is listed, whether it still runs or has died.
const rec = (over) => ({ requestId: 'r1', state: 'attached', provider: 'shell', childPaneId: 'terminal-a', startedAt: 0, request: { title: 'intake proof' }, ...over });
const NOW = 10 * 60_000;

test('a started terminal with no owner is listed; one with an owner is not', async () => {
  const auditUnaskedTerminals = await load();
  const live = new Set(['terminal-a', 'terminal-b']);
  const out = auditUnaskedTerminals({
    now: NOW,
    records: [rec({}), rec({ requestId: 'r2', childPaneId: 'terminal-b' })],
    owners: { helperPanes: new Set(['terminal-b']), livePanes: live },
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].pane, 'terminal-a');
  assert.equal(out[0].kind, 'no-owner');
});

test('a dead terminal is listed only when nobody owns it (Noam R-25657: the Income-Zen helper he asked for is not unasked)', async () => {
  const auditUnaskedTerminals = await load();
  const out = auditUnaskedTerminals({
    now: NOW,
    records: [rec({}), rec({ requestId: 'r2', childPaneId: 'terminal-b' })],
    owners: { helperPanes: new Set(['terminal-b']), livePanes: new Set() },
  });
  assert.deepEqual(out.map((f) => f.kind).sort(), ['dead-no-owner']);
});

test('a terminal started a minute ago is given time, and failed starts are not terminals', async () => {
  const auditUnaskedTerminals = await load();
  const out = auditUnaskedTerminals({ now: NOW, records: [rec({ startedAt: NOW - 30_000 }), rec({ requestId: 'r3', state: 'failed' })], owners: { livePanes: new Set(['terminal-a']) } });
  assert.deepEqual(out, []);
});

test('the sweep in the bridge writes the audit file', () => {
  const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.ok(server.includes('unasked-terminals.mjs'), 'the bridge imports the audit');
  assert.ok(server.includes('unasked-terminals.json'), 'the bridge writes the audit file');
});
