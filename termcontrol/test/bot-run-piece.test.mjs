import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const bridge = process.env.TC_TEST_SOURCE_ROOT ? path.join(process.env.TC_TEST_SOURCE_ROOT, 'termcontrol/bridge') : fileURLToPath(new URL('../bridge/', import.meta.url));

test('launching a model has one owner: the run piece, which knows no bots, chat or queue', async () => {
  const bots = fs.readFileSync(path.join(bridge, 'bots.mjs'), 'utf8'), run = fs.readFileSync(path.join(bridge, 'bot-run.mjs'), 'utf8');
  assert.doesNotMatch(bots, /function (runBrain|brainCommand|brainEnv|parseBrainLine)\b/, 'nothing that launches a model is left in the bots file');
  assert.doesNotMatch(bots, /from 'node:child_process'/);
  assert.doesNotMatch(run, /from '\.\/bots\.mjs'|chat\.jsonl|class Bots/);
  const a = await import('../bridge/bots.mjs'), b = await import('../bridge/bot-run.mjs');
  for (const name of ['runBrain', 'brainCommand', 'brainEnv', 'parseBrainLine', 'findBinary', 'brainBrief', 'browserMcp']) assert.equal(a[name], b[name], `${name} is one function, imported, not copied`);
});
