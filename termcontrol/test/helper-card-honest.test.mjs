import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

// D88 (Noam 31 Oct): a helper card showed a file path as its task and "Working on it" for 2 minutes with nothing happening.
const html = fs.readFileSync(path.join(import.meta.dirname, '../app/index.html'), 'utf8');
const grab = (start, end) => { const a = html.indexOf(start); assert.ok(a >= 0, start); const b = html.indexOf(end, a); return html.slice(a, b); };
const code = [
  grab('const childTaskGoal=', '\nlet visitNotice'),
  grab('const stallAge =', '\n'),
].join('\n');
const ctx = vm.createContext({ ui: (en) => en });
vm.runInContext(code + '\nthis.api={shortTask,technicalTask,busyWords};', ctx);
const { shortTask, technicalTask, busyWords } = ctx.api;

const delivered = 'Goal: Cut the intro of the demo video\nFull instructions: Read /home/x/.local/share/terminal-workspace/child-tasks/abc-123.md and carry out the instructions in it.';

test('a delivered task shows its goal in plain words, never the file path', () => {
  assert.equal(shortTask(delivered), 'Cut the intro of the demo video');
  assert.equal(technicalTask(delivered), true);
});
test('working needs fresh evidence', () => {
  assert.equal(busyWords({ stalledForMs: 0, producing: true }, []), 'Working on it');
  assert.equal(busyWords({ stalledForMs: 60_000 }, []), 'Working on it');
});
test('2 minutes with no first event says not started yet, with the age', () => {
  const t = busyWords({ stalledForMs: 125_000 }, [{ kind: 'user', text: 'x' }]);
  assert.match(t, /^Not started yet/); assert.match(t, /2m/);
});
test('a helper that spoke before and went quiet says no activity, not working', () => {
  const t = busyWords({ stalledForMs: 300_000 }, [{ kind: 'user' }, { kind: 'assistant', text: 'ok' }]);
  assert.match(t, /^No activity for 5m/);
});

test('a real sentence of progress is readable text, a short step label stays muted', () => {
  const c = vm.createContext({});
  vm.runInContext(grab('const activityClass=', '\n'), c);
  vm.runInContext('this.f=activityClass', c);
  assert.equal(c.f('Checking something'), 'bot-activity');
  assert.equal(c.f("Desk and the job board are both running, but its health page reports a failure."), 'bot-activity bot-narration');
});
