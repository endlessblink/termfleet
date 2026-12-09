#!/usr/bin/env node
// A stand-in for the Claude Code CLI in print mode with stream-json in and out. No AI and no network. It starts the
// MCP tool server it is given, exactly like the real CLI, so the tool path is tested for real.
// Words in a message choose what it does: ASK (asks Noam), FILE (shows a file), CRASH (stops once), SLOW (takes 1.5 s).
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const mcp = JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.agentd;
const resumed = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : null;
const session = resumed || `fake-session-${process.pid}`;
const out = event => process.stdout.write(`${JSON.stringify({ session_id: session, ...event })}\n`);

let toolServer = null, nextId = 1;
const waiting = new Map();
function tools() {
  if (toolServer) return toolServer;
  toolServer = spawn(mcp.command, mcp.args, { env: { ...process.env, ...mcp.env }, stdio: ['pipe', 'pipe', 'inherit'] });
  createInterface({ input: toolServer.stdout }).on('line', line => { const m = JSON.parse(line); waiting.get(m.id)?.(m); waiting.delete(m.id); });
  return toolServer;
}
const rpc = (method, params) => new Promise(resolve => { const id = nextId++; waiting.set(id, resolve); tools().stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

out({ type: 'system', subtype: 'init', cwd: process.cwd() });
let chain = Promise.resolve();
createInterface({ input: process.stdin }).on('line', line => {
  chain = chain.then(async () => {
    const message = JSON.parse(line);
    const text = message.message.content.map(b => b.text).join('');
    if (text.includes('CRASH')) {
      const marker = join(process.cwd(), '.crashed-once');
      if (!existsSync(marker)) { writeFileSync(marker, '1'); out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'make', description: 'בונה' } }] } }); process.exit(1); }
    }
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/x/page-1.png' } }] } });
    if (text.includes('HANG')) await sleep(60_000); // an engine that goes silent mid-turn
    if (text.includes('SLOW')) {
      out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { description: 'משווה את האיור לעמוד 1' } }] } });
      await sleep(1500);
    }
    let answer = `ענית: ${text}`;
    if (text.includes('ASK')) {
      await rpc('initialize', { protocolVersion: '2025-06-18' });
      const r = await rpc('tools/call', { name: 'ask_owner', arguments: { question: 'איזו גרסה?', options: ['גרסה 1', 'גרסה 2'] } });
      answer = `שאלתי: ${r.result.content[0].text.slice(0, 20)}`;
    }
    if (text.includes('FILE')) {
      const file = join(process.cwd(), 'spread-4.png');
      // A real (1x1) picture, so the chat screen can show it.
      writeFileSync(file, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
      const r = await rpc('tools/call', { name: 'send_file', arguments: { path: file, caption: 'כפולה 4' } });
      if (r.result.isError) answer = `file failed: ${r.result.content[0].text}`;
    }
    if (text.includes('MODEL')) answer = `model=${process.argv.includes('--model') ? process.argv[process.argv.indexOf('--model') + 1] : 'default'}`;
    if (text.includes('HELPER')) {
      const r = await rpc('tools/call', { name: 'start_helper', arguments: { title: 'איור כפולה 4', task: 'צייר את כפולה 4', provider: 'codex', why: 'routine render' } });
      const s = await rpc('tools/call', { name: 'helper_status', arguments: {} });
      answer = `עוזר: ${r.result.isError ? 'נכשל ' : ''}${r.result.content[0].text} | ${s.result.content[0].text}`;
    }
    out({ type: 'assistant', message: { content: [{ type: 'text', text: answer }] } });
    out({ type: 'result', subtype: 'success', is_error: false, result: answer, usage: { input_tokens: 10, output_tokens: 5 } });
  });
});
process.stdin.on('end', () => chain.then(() => { toolServer?.kill(); process.exit(0); }));
