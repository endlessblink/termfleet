#!/usr/bin/env node
// After the holder's own tool call (S2.123, R-36758): records what its held worktrees look like now, so that before its next call
// anything that differs can be told as someone else's change (hooks/pre-tool.mjs). Never refuses, never prints, never waits more than
// 2 s; off with the same switch as the refusals (MASTER_PLAN_GATE=off, ~/.config/master-plan/gate.off).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openBoard, worktreeOf, snapshotOf } from '../board.mjs';

if (process.env.MASTER_PLAN_GATE === 'off' || fs.existsSync(path.join(os.homedir(), '.config', 'master-plan', 'gate.off'))) process.exit(0);
setTimeout(() => process.exit(0), Number(process.env.MASTER_PLAN_HOOK_TIMEOUT_MS) > 0 ? Number(process.env.MASTER_PLAN_HOOK_TIMEOUT_MS) : 2000);
let raw = '';
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  let board;
  try {
    const payload = JSON.parse(raw || '{}');
    const session = payload.session_id;
    const wt = worktreeOf(path.resolve(payload.worktree || payload.cwd || process.cwd()));
    if (!session || !wt) process.exit(0);
    board = openBoard({ cwd: wt, busyMs: 1000 });
    for (const c of board.openClaims().filter((x) => x.session === session && x.worktree)) {
      const now = snapshotOf(c.worktree), was = board.record('snapshot', String(c.id));
      // Written only when it changed: most steps change nothing, and a board write is the slow part.
      if (!was || was.head !== now.head || JSON.stringify(was.files) !== JSON.stringify(now.files)) board.setRecord('snapshot', String(c.id), { ...now, at: Date.now() });
    }
  } catch { /* a missed record is not a refusal */ } finally { board?.close(); }
  process.exit(0);
});
