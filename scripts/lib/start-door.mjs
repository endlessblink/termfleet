// The one door a bot starts a terminal through. Every start is one entry in that bot's chat: asked, then started or refused with a
// plain reason. The bridge is the only writer; a bot that cannot get its entry starts nothing, so no start is ever unrecorded.
// A person, or an agent in a terminal, has no bot chat: for them this does nothing and the command works as it always did.
import { spawnSync } from 'node:child_process';

const BOT_CALLER_TOKEN_ENV = 'TERMFLEET_BOT_CALLER_TOKEN';

export const START_ENTRY_ENV = 'TERMFLEET_START_ENTRY'; // the entry of the command that called this one

function post(body, env) {
  const token = env[BOT_CALLER_TOKEN_ENV];
  let target;
  try { target = new URL(env.TERMFLEET_BOT_BRIDGE_URL || `http://127.0.0.1:${env.TC_PORT || '7810'}`); } catch { return null; }
  if (!/^[0-9a-f]{64}$/.test(token || '') || target.protocol !== 'http:' || target.hostname !== '127.0.0.1') return null;
  // Synchronous: the entry is stored before the next step runs. The caller key goes by stdin, never argv.
  const sent = spawnSync('curl', ['-sS', '--max-time', '8', '-X', 'POST', '-H', 'content-type: application/json', '-H', '@-', '--data-binary', JSON.stringify(body), `${target.origin}/api/bot/start`],
    { input: `x-termfleet-bot-caller: ${token}\n`, encoding: 'utf8', timeout: 10000 });
  try { return sent.status === 0 ? JSON.parse(sent.stdout) : null; } catch { return null; }
}

let open = null;

/** Ask. Returns null when there is nothing to record (not a bot), else the entry; `refused` is the reason when the answer is no. */
export function askStart(request, env = process.env) {
  if (!env[BOT_CALLER_TOKEN_ENV]) return null;
  if (env[START_ENTRY_ENV]) { open = { id: env[START_ENTRY_ENV] }; return open; }
  const reply = post({ op: 'ask', ...request }, env);
  if (!reply?.id) return { refused: reply?.reason || 'The start could not be recorded, so nothing was started.' };
  if (reply.ok !== true) return { refused: reply.reason || 'The start was refused.' };
  open = { id: reply.id, ...(reply.stale ? { stale: reply.stale } : {}) };
  env[START_ENTRY_ENV] = reply.id; // a command this one calls belongs to the same entry
  return open;
}

/** Confirm exact input and native identity before publishing this same start's request. */
export function prepareStart(details, env = process.env) {
  if (!env[BOT_CALLER_TOKEN_ENV]) return null;
  if (!open?.id) return { ok: false, reason: 'The original start entry is missing.' };
  const reply = post({ op: 'prepare', ...details, id: open.id }, env);
  if (reply?.ok !== true || typeof reply.retained !== 'boolean' || reply.id !== open.id || reply.launchId !== details.request?.requestId)
    return { ok: false, reason: reply?.reason || 'The exact launch intent could not be confirmed, so nothing was started.' };
  return reply;
}

/** What became of it. The first answer stands; a later one changes nothing. */
export function settleStart(state, { reason = null, pane = null, assignmentId = null } = {}, env = process.env) {
  if (!open?.id) return;
  post({ op: 'settle', id: open.id, state, ...(reason ? { reason: String(reason).replace(/\s+/g, ' ').trim().slice(0, 600) } : {}), ...(pane ? { pane } : {}), ...(assignmentId ? { assignmentId } : {}) }, env);
}

/** One message to an agent: `asked` before any input, then what was done with it. Null: not a bot; `ok` false: it could not be recorded. */
export function noteDelivery(note, env = process.env) { return env[BOT_CALLER_TOKEN_ENV] ? post({ op: 'delivery', ...note }, env) || { ok: false } : null; }

/** What a bot's own command says about work it sent, followed, read to the end or closed. Best effort: the sweep sees the rest. */
export function noteHandOff(note, env = process.env) { if (env[BOT_CALLER_TOKEN_ENV]) post({ op: 'hand-off', ...note }, env); }
