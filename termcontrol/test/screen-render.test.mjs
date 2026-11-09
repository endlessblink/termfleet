import test from 'node:test';
import assert from 'node:assert/strict';

// Noam 9 Nov (screenshot): a helper's screen showed bullets with the Hebrew and letters missing, because the screen was built by
// stripping codes from scrollback. A redrawn line must read as the user sees it.
test('the screen is drawn by an emulator: redrawn lines and Hebrew come out whole', async () => {
  const mod = await import('../bridge/liveness.mjs');
  assert.equal(typeof mod.renderScreen, 'function', 'renderScreen exists');
  const raw = '\u001b[2J\u001b[H• Working (3s)\r\n• התחזית מוכנה\r\n\u001b[1;1H• Working (10s • esc to interrupt)';
  const out = await mod.renderScreen(raw, 10);
  assert.match(out, /Working \(10s • esc to interrupt\)/);
  assert.match(out, /התחזית מוכנה/);
});

test('a line longer than the emulator width stays one line (drafts and questions are compared whole)', async () => {
  const mod = await import('../bridge/liveness.mjs');
  assert.equal(typeof mod.renderScreen, 'function', 'renderScreen exists');
  const { renderScreen } = mod;
  const long = 'א'.repeat(50) + ' ' + 'x'.repeat(400);
  const out = await renderScreen(`› ${long}\n100% left`, 10);
  assert.ok(out.split('\n').includes(`› ${long}`), 'the long draft is one line');
});

test('lone line feeds (no carriage return) do not staircase the screen', async () => {
  const mod = await import('../bridge/liveness.mjs');
  assert.equal(typeof mod.renderScreen, 'function', 'renderScreen exists');
  const out = await mod.renderScreen('› first line\nsecond line\n100% left', 10);
  assert.deepEqual(out.split('\n'), ['› first line', 'second line', '100% left']);
});
