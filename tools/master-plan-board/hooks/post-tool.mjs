#!/usr/bin/env node
// After the holder's own tool call (S2.123, R-36758): records what its held worktrees look like now, so that before its next call
// anything that differs can be told as someone else's change (hooks/pre-tool.mjs). Never refuses, never prints, never waits more than
// 2 s; off with the same switch as the refusals (MASTER_PLAN_GATE=off, ~/.config/master-plan/gate.off).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openBoard, worktreeOf, snapshotOf } from '../board.mjs';

if (process.env.MASTER_PLAN_GATE === 'off' || fs.existsSync(path.join(os.homedir(), '.config', 'master-plan', 'gate.off'))) process.exit(0);
let agy = false;
const done = () => { if (agy) process.stdout.write('{}'); process.exit(0); };
setTimeout(done, Number(process.env.MASTER_PLAN_HOOK_TIMEOUT_MS) > 0 ? Number(process.env.MASTER_PLAN_HOOK_TIMEOUT_MS) : 2000);
let raw = '';
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  let board;
  try {
    const payload = JSON.parse(raw || '{}');
    // Antigravity's shape (conversationId, workspacePaths) wants an empty JSON answer; Claude Code and Codex want none.
    agy = !payload.hook_event_name && ('conversationId' in payload || Boolean(payload.toolCall));
    const session = (agy ? payload.conversationId : payload.session_id) || null;
    const wt = worktreeOf(path.resolve(payload.worktree || payload.cwd || (agy && payload.workspacePaths?.[0]) || process.cwd()));
    if (!wt) done();
    board = openBoard({ cwd: wt, busyMs: 1000 });
    // The holder: the session a claim is bound to, or, for a claim with no session, whoever works in its worktree.
    for (const c of board.openClaims().filter((x) => x.worktree && (x.session ? x.session === session : x.worktree === wt))) {
      const now = snapshotOf(c.worktree), was = board.record('snapshot', String(c.id));
      // Written only when it changed: most steps change nothing, and a board write is the slow part.
      if (!was || was.head !== now.head || JSON.stringify(was.files) !== JSON.stringify(now.files)) board.setRecord('snapshot', String(c.id), { ...now, at: Date.now() });
    }
  } catch { /* a missed record is not a refusal */ } finally { try { board?.close(); } catch { /* closing never fails the step */ } }
  done();
});
