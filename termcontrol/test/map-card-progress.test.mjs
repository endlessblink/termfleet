import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('S2.64: the map terminal card draws a progress hairline that cannot change the header height', () => {
  const src = [
    '../../src/components/MagicCanvas.tsx',
    '../../src/components/CanvasNodeView.tsx',
    '../../src/components/magicCanvasStyles.ts',
  ].map((rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')).join('\n');
  const at = src.indexOf('data-testid="terminal-progress-hairline"');
  assert.ok(at > 0, 'the hairline exists in the terminal header');
  const block = src.slice(at - 200, at + 700);
  assert.match(block, /position: "absolute"/, 'absolute, so no layout change');
  assert.match(block, /terminalProgressPercent \?\? 100/, 'real width from the task list, else a dim full line');
  assert.match(block, /terminalProgressPercent === null \? 0\.25/, 'dim when there is no task list');
  assert.match(src, /terminalNodeHeader: \{[^}]*position: "relative"/s, 'the header is the positioning parent');
});
