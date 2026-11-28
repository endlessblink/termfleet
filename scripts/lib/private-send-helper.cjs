// Test plumbing for the private send check (scripts/private-send-check.mjs): a stand-in Codex helper in a real terminal. Like Codex
// it keeps its conversation file open and records every message it receives there (the record the bridge reads as proof), holds
// the conversation's writer lock while it runs, exits on "EXIT now", and continues the same conversation with `resume <id>`.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), readline = require('node:readline');
const args = process.argv.slice(2), at = args.indexOf('resume'), mode = at >= 0 ? 'resume' : 'new', given = at >= 0 ? args[at + 1] : null, id = given || crypto.randomUUID(), home = process.env.HOME, d = new Date();
const dir = path.join(home, '.codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
fs.mkdirSync(dir, { recursive: true });
const file = fs.readdirSync(dir).map((n) => path.join(dir, n)).find((f) => f.endsWith(`${id}.jsonl`)) || path.join(dir, `rollout-${d.toISOString().replace(/[:.]/g, '-')}-${id}.jsonl`);
if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify({ timestamp: d.toISOString(), type: 'session_meta', payload: { id, cwd: process.cwd() } }) + '\n');
// Codex keeps its conversation file open while it runs; the terminal service knows the agent by that open file.
const out = fs.openSync(file, 'a');
const locks = path.join(home, '.codex', 'thread-writer-locks'); fs.mkdirSync(locks, { recursive: true });
const lock = fs.openSync(path.join(locks, `${id}.lock`), 'w');
// As read from his real helpers (26 Nov): the native codex also holds writer locks of threads whose files are not open, and runs
// about two dozen tool processes under it (tool servers, a code runner). The terminal service's check walks all of them.
const extraLocks = [crypto.randomUUID(), crypto.randomUUID()].map((t) => fs.openSync(path.join(locks, `${t}.lock`), 'w'));
const tools = Array.from({ length: Number(process.env.HELPER_TOOLS || 24) }, () => require('node:child_process').spawn('sleep', ['3600'], { stdio: 'ignore' }));
const endTools = () => { for (const t of tools) { try { t.kill('SIGKILL'); } catch { /* gone */ } } };
process.on('exit', endTools);
// Like Codex, a task given at launch (a new start, or `resume <id> <task>`) is the conversation's next user message.
const launchTask = mode === 'resume' ? args[at + 2] : args[0];
const startTask = () => { if (launchTask) fs.writeSync(out, JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'user_message', message: launchTask } }) + '\n'); };
if (process.env.HELPER_STATE) fs.appendFileSync(process.env.HELPER_STATE, JSON.stringify({ started: id, mode, args, pid: process.pid, at: Date.now() }) + '\n');
// Like Codex: a folder its settings do not mark trusted asks first ("Trust this folder?"), and nothing else is read until it is
// answered. 1 trusts it and is saved, so it is asked once per folder; 2 quits.
const config = path.join(home, '.codex', 'config.toml');
const trusted = () => { try { return fs.readFileSync(config, 'utf8').includes(`[projects."${process.cwd()}"]\ntrust_level = "trusted"`); } catch { return false; } };
let asking = !trusted();
if (!asking) startTask();
if (asking) process.stdout.write(`Trust this folder?\n${process.cwd()}\n\n› 1. Trust and continue\n  2. Quit\n`);
else process.stdout.write(`HELPER-READY ${id}\n> `);
// Like Codex's full-screen input: keys arrive raw. A pasted block (bracketed paste) keeps its newlines inside one message, and Enter
// sends what was typed or pasted; Escape alone is the interrupt key and types nothing.
const rl = new (require('node:events').EventEmitter)();
if (process.stdin.isTTY) process.stdin.setRawMode(true);
let typed = '', pasting = false, pending = '';
process.stdin.on('data', (chunk) => {
  pending += chunk.toString('utf8');
  while (pending) {
    if (pasting) { const end = pending.indexOf('\u001b[201~'); if (end < 0) { typed += pending; pending = ''; break; } typed += pending.slice(0, end); pending = pending.slice(end + 6); pasting = false; continue; }
    if (pending.startsWith('\u001b[200~')) { pasting = true; pending = pending.slice(6); continue; }
    if (pending.startsWith('\u001b[') && pending.length < 6 && '\u001b[200~'.startsWith(pending)) break; // a paste marker split across reads
    const ch = pending[0]; pending = pending.slice(1);
    if (ch === '\r' || ch === '\n') { if (typed.trim()) rl.emit('line', typed); typed = ''; }
    else if (ch === '\u001b' || ch === '\u0003') { /* interrupt: nothing typed */ }
    else typed += ch;
  }
});
const subs = [];
rl.on('line', (line) => {
  if (asking) {
    if (line.trim() === '1') { fs.mkdirSync(path.dirname(config), { recursive: true }); fs.appendFileSync(config, `\n[projects."${process.cwd()}"]\ntrust_level = "trusted"\n`); asking = false; startTask(); process.stdout.write(`\x1b[2J\x1b[HHELPER-READY ${id}\n> `); }
    else if (line.trim() === '2') process.exit(0);
    return; // anything else typed into the question is not a message
  }
  // A sub-agent, as Codex starts one: its own conversation file, naming this conversation as its parent, kept open in this process.
  if (/SPAWN subagent/.test(line)) {
    const sub = crypto.randomUUID(), subFile = path.join(dir, `rollout-${new Date().toISOString().replace(/[:.]/g, '-')}-${sub}.jsonl`);
    // A real sub-agent's file carries its own header, then a copy of its parent's header (forked context).
    fs.writeFileSync(subFile, JSON.stringify({ timestamp: new Date().toISOString(), type: 'session_meta', payload: { id: sub, session_id: id, parent_thread_id: id, forked_from_id: id, source: { subagent: { thread_spawn: { parent_thread_id: id } } } } }) + '\n'
      + JSON.stringify({ timestamp: new Date().toISOString(), type: 'session_meta', payload: { id, cwd: process.cwd(), source: 'cli' } }) + '\n');
    subs.push(fs.openSync(subFile, 'a'));
  }
  // A finish is recorded like any message (so its send is proven), then the agent ends its own process a moment later.
  if (/EXIT now/.test(line)) setTimeout(() => { fs.closeSync(lock); fs.rmSync(path.join(locks, `${id}.lock`), { force: true }); process.exit(0); }, 1500);
  if (/EXIT now/.test(line)) { record(line); return; }
  // Like Codex: a message starts a turn that takes a while; one typed while a turn runs waits and is recorded when the next starts.
  waiting.push(line); next();
});
const turnMs = Number(process.env.HELPER_TURN_MS || 1500), waiting = [];
let busy = false;
function record(line) { fs.writeSync(out, JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'user_message', message: line } }) + '\n'); process.stdout.write(`GOT ${line.length}\n> `); }
function next() {
  if (busy || !waiting.length) return;
  busy = true; const line = waiting.shift(); record(line);
  fs.writeSync(out, JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'task_started' } }) + '\n');
  setTimeout(() => { fs.writeSync(out, JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'task_complete' } }) + '\n'); busy = false; next(); }, turnMs);
}
