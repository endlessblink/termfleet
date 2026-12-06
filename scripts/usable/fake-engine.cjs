#!/usr/bin/env node
// Stand-in for the `claude` and `codex` commands during `npm run usable`. No model is ever called.
// It is copied into a throwaway folder under both names; the name it was started with picks the output shape.
// Behaviour comes from the control file $USABLE_CTL (json), re-read on every start:
//   { "default": {delayMs, text, steps:[..], fail}, "<bot folder name>": {...} }
// A bot-specific entry wins over "default". `fail` makes the engine fail with that text.
// Every start is appended to $USABLE_ENGINE_LOG with the words it was given, so the run can prove
// which of the owner's messages really reached the engine.
const fs = require('node:fs');
const path = require('node:path');
const as = path.basename(process.argv[1]).startsWith('codex') ? 'codex' : 'claude';
const argv = process.argv.slice(2);
const bot = path.basename(process.cwd());
let all = {};
try { all = JSON.parse(fs.readFileSync(process.env.USABLE_CTL, 'utf8')); } catch {}
const ctl = { ...(all.default || {}), ...(all[bot] || {}) };
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const log = (extra) => { try { fs.appendFileSync(process.env.USABLE_ENGINE_LOG, JSON.stringify({ at: Date.now(), as, bot, pid: process.pid, argv: argv.map((a) => String(a).slice(0, 4000)), ...extra }) + '\n'); } catch {} };
const delay = Number(ctl.delayMs ?? 3000);
const steps = ctl.steps || ['ls', 'cat notes.md'];
const text = ctl.text || 'קיבלתי. בדקתי את מה שביקשת והכול תקין.';
let stdin = '';
process.stdin.on('data', (c) => { stdin += c; });
process.stdin.on('error', () => {});
process.on('SIGTERM', () => { log({ event: 'stopped' }); process.exit(143); });
process.on('SIGINT', () => { log({ event: 'stopped' }); process.exit(130); });

function main() {
  if (argv[0] === 'stuck-helper') { setInterval(() => {}, 1e6); return; } // a helper process that never gets a conversation
  if (argv.includes('--version') || argv.includes('-v')) { console.log(as === 'codex' ? 'codex-cli 0.0.0-usable-standin' : '0.0.0 (usable stand-in)'); process.exit(0); }

  if (as === 'codex') {
    if (argv[0] !== 'exec') { log({ event: 'unsupported' }); process.exit(2); }
    log({ event: 'start' });
    // A resumed conversation keeps its id, as the real engine does.
    out({ type: 'thread.started', thread_id: argv[1] === 'resume' && argv[2] ? argv[2] : 'usable-thread-' + process.pid });
    if (ctl.fail) { setTimeout(() => { out({ type: 'turn.failed', error: { message: ctl.fail } }); process.exit(1); }, delay); return; }
    steps.forEach((command, i) => {
      setTimeout(() => out({ type: 'item.started', item: { id: 'c' + i, type: 'command_execution', command } }), (delay * (i + 0.5)) / (steps.length + 1));
      setTimeout(() => out({ type: 'item.completed', item: { id: 'c' + i, type: 'command_execution', command, exit_code: 0, status: 'completed', aggregated_output: 'ok' } }), (delay * (i + 1)) / (steps.length + 1));
    });
    setTimeout(() => {
      out({ type: 'item.completed', item: { id: 'm', type: 'agent_message', text } });
      out({ type: 'turn.completed', usage: { input_tokens: 5, cached_input_tokens: 0, output_tokens: 1 } });
      log({ event: 'answered', stdinTail: stdin.slice(-4000) });
      process.exit(0);
    }, delay);
    return;
  }

  if (!argv.includes('-p')) { log({ event: 'unsupported' }); process.exit(2); }
  log({ event: 'start' });
  const sid = argv.includes('--session-id') ? argv[argv.indexOf('--session-id') + 1] : (argv.includes('--resume') ? argv[argv.indexOf('--resume') + 1] : 'usable-session');
  out({ type: 'system', subtype: 'init', session_id: sid, model: 'claude-fable-5-2' });
  if (ctl.fail) {
    setTimeout(() => {
      out({ type: 'assistant', error: ctl.fail, message: { model: '<synthetic>', content: [{ type: 'text', text: ctl.fail }] } });
      out({ type: 'result', subtype: 'error', is_error: true, result: ctl.fail, session_id: sid });
      process.exit(1);
    }, delay);
    return;
  }
  steps.forEach((command, i) => {
    setTimeout(() => out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't' + i, name: 'Bash', input: { command } }] } }), (delay * (i + 0.5)) / (steps.length + 1));
    setTimeout(() => out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't' + i, content: 'ok' }] } }), (delay * (i + 1)) / (steps.length + 1));
  });
  setTimeout(() => {
    out({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
    out({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: sid, usage: { input_tokens: 5, output_tokens: 3 } });
    log({ event: 'answered', stdinTail: stdin.slice(-4000) });
    process.exit(0);
  }, delay);
}
main();
