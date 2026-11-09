import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// S2.78 (Noam R-25606/R-25608, 9 Nov: "instead of me having to stumble upon them each time"): one timed sweep gathers
// the real-chat scorecard and every audit into a plain list, so findings reach him without him hunting.
const load = async () => { const mod = await import('../bridge/catch-all-sweep.mjs').catch(() => null); assert.ok(mod, 'the sweep module exists'); return mod; };
const SCORE = `bot  owner silent slow\nTOTAL 8 1 0\n\nThings Noam would have hit: 3 (silent 1, slow 0, results never reached him 1, failed hand-offs 0, errors 1)\n`;

test('the scorecard line and each audit become plain sentences, and a quiet system says so', async () => {
  const { buildFindings } = await load();
  const found = buildFindings({
    scorecardText: SCORE,
    unasked: { findings: [{ kind: 'dead-no-owner', title: 'intake proof' }, { kind: 'no-owner', title: 'x' }] },
    truth: { violations: [{ pane: 'p1' }] },
  });
  const text = found.lines.join('\n');
  assert.match(text, /3 things in your real chats/i);
  assert.match(text, /silent 1/);
  assert.match(text, /2 terminals nobody asked for/i);
  assert.match(text, /1 .*status.*(wrong|mismatch|disagree)/i);
  assert.equal(found.clear, false);
  const quiet = buildFindings({ scorecardText: 'Things Noam would have hit: 0 (silent 0, slow 0, results never reached him 0, failed hand-offs 0, errors 0)\n', unasked: { findings: [] }, truth: { violations: [] } });
  assert.equal(quiet.clear, true);
  assert.match(quiet.lines.join(' '), /nothing/i);
});

test('only classes that were not reported last time are new', async () => {
  const { newClasses } = await load();
  assert.deepEqual(newClasses(['silent', 'unasked'], ['silent']), ['unasked']);
  assert.deepEqual(newClasses([], ['silent']), []);
});

test('the bridge runs the sweep on a timer and writes what-i-found', () => {
  const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.ok(server.includes('catch-all-sweep.mjs'), 'the bridge imports the sweep');
  assert.ok(server.includes('what-i-found.json'), 'the bridge writes the findings file');
});
