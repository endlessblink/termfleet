import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Bots } from '../bridge/bots.mjs';
import { createExclusiveOwnerLauncher } from '../bridge/owner-exclusive-launch.mjs';

// 7 Nov: a bot's "start a helper for this request" was refused with "the keeper cannot verify this exact launch authority" and the bot left the request open.
// The real reason was that the keeper has no trusted launch source configured in this install. The refusal must say that.
test('a keeper without a configured launch source is reported as not switched on, not as an unverifiable authority', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-launch-unconfigured-'));
  const bots = new Bots({ dir: path.join(root, 'bots'), fill: () => null, run: async () => ({ text: 'ok' }) });
  const launch = createExclusiveOwnerLauncher({ bots, workspacePath: path.join(root, 'workspace.json'), callerOptions: { base: path.join(root, 'callers') },
    requestSnapshot: async () => ({ ok: true, value: { type: 'error', message: 'exclusive_source_unconfigured' } }) });
  const caller = { id: 'abcdef123456', generationId: 'g', issuingTurnId: 't', callerReceiptRef: 'r', sessionId: 's' };
  const result = await launch(caller, { assignmentId: randomUUID(), projectId: 'project-x' });
  assert.equal(result.ok, false);
  assert.equal(result.notSent, true);
  assert.equal(result.code, 'exclusive_launch_not_configured');
  assert.match(result.message, /not switched on/);
  assert.match(result.message, /Nothing was started/);
  assert.doesNotMatch(result.message, /cannot verify/);
});
