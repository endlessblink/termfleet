// S2.93 proof test (Noam R-25932): nothing recorded a tap that did nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handlePushRoutes } from '../bridge/push-routes.mjs';

test('the page records a lost tap and the service has a route that keeps it', async () => {
  assert.match(fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8'), /function tapLostReason\(button,x,y\)/);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-tap-route-'));
  const previousConfig = process.env.TC_CONFIG_DIR;
  process.env.TC_CONFIG_DIR = root;
  try {
    assert.equal(fs.realpathSync(process.env.TC_CONFIG_DIR), root, 'the route writes only to its disposable configuration');
    const file = path.join(root, 'tap-trace.jsonl'), request = { method: 'POST' }, response = {}, replies = [];
    let body = { kind: 'tap-lost', why: 'redrawn under the finger', button: 'Go ahead\nnow', where: 'question', width: 390, message: 'not diagnostic data' };
    const dependencies = {
      readJson: async (req, limit) => { assert.equal(req, request); assert.equal(limit, 2048); return body; },
      json: (res, status, value) => { assert.equal(res, response); replies.push({ status, value }); },
    };
    assert.equal(await handlePushRoutes(request, response, new URL('http://private.test/api/tap-trace'), dependencies), true);
    const row = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(Number.isSafeInteger(row.at));
    assert.deepEqual({ ...row, at: 0 }, { at: 0, kind: 'tap-lost', why: 'redrawn under the finger', button: 'Go ahead now', where: 'question', width: 390 });
    assert.deepEqual(replies, [{ status: 200, value: { ok: true } }]);
    body = { kind: 'normal-tap', button: 'Go ahead' };
    assert.equal(await handlePushRoutes(request, response, new URL('http://private.test/api/tap-trace'), dependencies), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), row, 'ordinary taps do not add diagnostic rows');
    assert.equal(await handlePushRoutes(request, response, new URL('http://private.test/api/unrelated'), dependencies), false);
  } finally {
    if (previousConfig === undefined) delete process.env.TC_CONFIG_DIR; else process.env.TC_CONFIG_DIR = previousConfig;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
