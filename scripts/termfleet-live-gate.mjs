#!/usr/bin/env node
// Stop hook (Claude Code). Noam 7 Nov: "always tell me if what you built is in the live version. make it something that you cant skip over".
// If this turn touched shipped code, the final message MUST carry the computed "Live version:" line. The check reads git and the running system itself.
// Off (emergency only): TERMFLEET_LIVE_GATE=off. Any internal error lets the turn end (never traps a session).
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { decideLive, liveFacts, gitFor, filesTouched } from './lib/live-status.mjs';
import { stopGuard } from './lib/stop-loop-guard.mjs';

/** Pure: does the final message state the computed verdict? */
export function decideLiveGate({ text, result }) {
  if (process.env.TERMFLEET_LIVE_GATE === 'off' || !result || result.verdict === 'NO-CODE') return { ok: true };
  const said = result.verdict === 'LIVE' ? /Live version:\s*LIVE\b/i.test(text) : /Live version:\s*NOT LIVE\b/i.test(text);
  if (said) return { ok: true };
  return { ok: false, message: `Live-version gate: this turn touched shipped code, so your final message must say whether it is in the live version.\nWrite this line (it is computed from git and the running system, not from memory):\n${result.line}\nChanged files:\n${result.rows.map((r) => `- ${r.state}: ${r.file}`).join('\n')}\nNoam: "always tell me if what you built is in the live version."` };
}

const rowsOf = (transcript) => String(transcript || '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const isRealUser = (o) => o.type === 'user' && (typeof o.message?.content === 'string' || (Array.isArray(o.message?.content) && o.message.content.some((b) => b?.type === 'text') && !o.message.content.some((b) => b?.type === 'tool_result')));

/** Everything the current turn sent to tools (commands, file paths) and when the turn began. */
export function currentTurn(transcript) {
  const rows = rowsOf(transcript);
  let start = 0; rows.forEach((o, i) => { if (isRealUser(o)) start = i; });
  const inputs = [];
  for (const o of rows.slice(start)) {
    const c = o.message?.content;
    if (o.type === 'assistant' && Array.isArray(c)) for (const b of c) if (b?.type === 'tool_use') inputs.push(b.input?.command || b.input?.file_path || b.input?.path || JSON.stringify(b.input || {}).slice(0, 4000));
  }
  return { inputs, since: Date.parse(rows[start]?.timestamp) || null };
}
function lastAssistantText(transcript) {
  for (const o of rowsOf(transcript).reverse()) {
    if (o.type !== 'assistant') continue;
    const c = o.message?.content;
    const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') : '';
    if (text.trim()) return text;
  }
  return '';
}

/** Claude Code sets stop_hook_active when a Stop hook already blocked this flow: the gate asks once per flow, never again. */
export const alreadyBlocked = (payload) => Boolean(payload?.stop_hook_active || payload?.stopHookActive);

const startedAsCommand = (() => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (startedAsCommand) {
  let payload = {};
  try {
    payload = JSON.parse(readFileSync(0, 'utf8') || '{}');
    if (alreadyBlocked(payload)) process.exit(0);
    const transcript = readFileSync(payload.transcript_path, 'utf8');
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const { inputs, since } = currentTurn(transcript);
    const files = filesTouched({ inputs, repo, since });
    const result = decideLive({ files, facts: liveFacts(), git: gitFor(repo) });
    const r = decideLiveGate({ text: lastAssistantText(transcript), result });
    if (!r.ok && stopGuard({ session: payload.session_id, gate: 'live-gate', reason: r.message }).block) { process.stderr.write(r.message + '\n'); process.exit(2); }
  } catch { process.exit(0); }
}
