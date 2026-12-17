// Q.51 (17 Dec 2026): Noam tapped "כן, אני סומך על התיקייה" and saw "startup_menu_not_open; nothing was sent"; the
// answer never reached the terminal. The terminal service refused because its own check misread Claude's screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { once } from 'node:events';
import { startupCard } from '../bridge/asks.mjs';

// The live watchpost-7 trust screen as the bridge rendered it (kept inline so the proof also runs on the old version).
const plain = "\n───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────\n Accessing workspace:\n\n /media/endlessblink/data/ci-work/merge-guard/endlessblink__watchpost/revive/watchpost-7-20261216-2157\n\n Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source project, or work from\n your team). If not, take a moment to review what's in this folder first.\n\n Claude Code'll be able to read, edit, and execute files here.\n\n Security guide\n\n ❯ No, exit\n   Yes, I trust this folder\n\n Enter to confirm · Esc to cancel";
const cursorOnYes = plain.replace(/^(\s*)❯ No, exit$/m, '$1  No, exit').replace(/^(\s*)  Yes, I trust this folder$/m, '$1❯ Yes, I trust this folder');

test('"Yes, I trust this folder" reaches Claude even when the terminal service misreads its trust screen', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trust-answer-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const socketPath = path.join(root, 'daemon.sock'), id = 'terminal-trust-fixture';
  const previous = { TC_CONFIG_DIR: process.env.TC_CONFIG_DIR, TERMFLEET_DAEMON_SOCKET: process.env.TERMFLEET_DAEMON_SOCKET, XDG_DATA_HOME: process.env.XDG_DATA_HOME };
  Object.assign(process.env, { TC_CONFIG_DIR: root, TERMFLEET_DAEMON_SOCKET: socketPath, XDG_DATA_HOME: path.join(root, 'data') });
  t.after(() => { for (const [k, v] of Object.entries(previous)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  const typed = [];
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    let wire = ''; socket.on('data', (d) => wire += d); socket.on('end', () => {
      const req = JSON.parse(wire);
      const result = req.type === 'writeStartupMenuInput' ? { type: 'error', message: 'startup_menu_not_open; nothing was sent' }
        : req.type === 'writeSession' ? (typed.push(req.data), { ok: true }) : { data: '' };
      socket.end(JSON.stringify(result));
    });
  });
  server.listen(socketPath); await once(server, 'listening'); t.after(() => server.close());

  const { answerScreenChoice } = await import('../bridge/send.mjs');
  const pane = { id, provider: 'claude', sessionId: null, turn: 'idle', cwd: '/p/watchpost-7', managedAgentProvider: 'claude', runtimeRunId: 'run-1',
    providerPresence: { state: 'starting', provider: 'claude', runtimeRunId: 'run-1', rootPid: 20, rootStartTime: '100', pid: 21, startTime: '101' } };
  const card = startupCard(pane, plain);
  const yes = card.options.find((o) => o.label === 'Yes, I trust this folder');
  // The live screen follows what was typed: Down moves the cursor to Yes, Enter leaves the menu.
  const screen = async () => (typed.includes('\r') ? '╭ Welcome to Claude Code ╮\n> ' : typed.includes('\x1b[B') ? cursorOnYes : plain);
  const result = await answerScreenChoice(pane, card, yes.key, { screen, live: async () => new Set([id]), pause: async () => {}, record: () => {} });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(typed, ['\x1b[B', '\r']);
});
