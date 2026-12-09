#!/usr/bin/env node
// Stand-in for termfleet-child in tests: records its arguments, writes the new terminal's status file like the
// status hook would, and prints the reply the real CLI prints. Never opens a terminal.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { paneSidecarPath } from '../../scripts/lib/agent-status-paths.mjs';

const args = process.argv.slice(2);
const get = flag => args[args.indexOf(flag) + 1];
appendFileSync(process.env.FAKE_CHILD_LOG, `${JSON.stringify({ args, task: readFileSync(get('--task-file'), 'utf8') })}\n`);
if (process.env.FAKE_CHILD_REFUSE) { process.stdout.write(`${JSON.stringify({ ok: false, reason: 'refused', detail: 'the app is closed' })}\n`); process.exit(3); }
const pane = 'terminal-11111111-2222-3333-4444-555555555555-pane-1';
const file = paneSidecarPath(pane);
mkdirSync(join(file, '..'), { recursive: true });
writeFileSync(file, JSON.stringify({ paneId: pane, turn: 'working', now: 'מצייר את כפולה 4', updatedAt: Date.now() }));
process.stdout.write(`${JSON.stringify({ ok: true, childPaneId: pane })}\n`);
