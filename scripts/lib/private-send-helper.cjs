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
// Like Codex, a task given at launch (a new start, or `resume <id> <task>`) is the conversation's next user message.
const launchTask = mode === 'resume' ? args[at + 2] : args[0];
if (launchTask) fs.writeSync(out, JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'user_message', message: launchTask } }) + '\n');
if (process.env.HELPER_STATE) fs.appendFileSync(process.env.HELPER_STATE, JSON.stringify({ started: id, mode, args, pid: process.pid, at: Date.now() }) + '\n');
process.stdout.write(`HELPER-READY ${id}\n> `);
const rl = readline.createInterface({ input: process.stdin });
const subs = [];
rl.on('line', (line) => {
  // A sub-agent, as Codex starts one: its own conversation file, naming this conversation as its parent, kept open in this process.
  if (/SPAWN subagent/.test(line)) {
    const sub = crypto.randomUUID(), subFile = path.join(dir, `rollout-${new Date().toISOString().replace(/[:.]/g, '-')}-${sub}.jsonl`);
    fs.writeFileSync(subFile, JSON.stringify({ timestamp: new Date().toISOString(), type: 'session_meta', payload: { id: sub, session_id: id, parent_thread_id: id, forked_from_id: id } }) + '\n');
    subs.push(fs.openSync(subFile, 'a'));
  }
  // A finish is recorded like any message (so its send is proven), then the agent ends its own process a moment later.
  if (/EXIT now/.test(line)) setTimeout(() => { fs.closeSync(lock); fs.rmSync(path.join(locks, `${id}.lock`), { force: true }); process.exit(0); }, 1500);
  fs.writeSync(out, JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'user_message', message: line } }) + '\n');
  process.stdout.write(`GOT ${line.length}\n> `);
});
