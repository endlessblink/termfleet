#!/usr/bin/env node
// Read-only: the real-chat proof of E-25 (a bot's stated next step is kept). Prints, for one bot and one routine since a time, the
// routine's runs, the reply's next step, each commitment and how it ended (done with evidence, asked with its card, withdrawn by
// the bot or by the bridge), the wakes, the row he was shown when the bridge gave up, and the routine's stored text and lastResult.
//   node scripts/commitment-proof.mjs <bot id> <routine id> [--since 2026-11-29T00:00]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chatStore } from '../termcontrol/bridge/chat-store.mjs';

const [botId, routineId] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const sinceArg = process.argv.includes('--since') ? process.argv[process.argv.indexOf('--since') + 1] : null;
if (!botId || !routineId) { console.error('usage: node scripts/commitment-proof.mjs <bot id> <routine id> [--since <local time>]'); process.exit(2); }
const config = process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config/termcontrol');
const since = sinceArg ? Date.parse(sinceArg) : 0;
const at = (ms) => new Date(ms).toLocaleString('en-GB', { hour12: false }).replace(',', '');
const rows = chatStore(path.join(config, 'bots', botId)).text().split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((r) => r && (r.at || 0) >= since);
const runs = rows.filter((r) => r.role === 'operator' && r.origin === 'routine' && r.routine?.id === routineId);
for (const run of runs) {
  console.log(`\nRUN ${at(run.at)} (${run.id})${/What you learned the last time/.test(run.text || '') ? ' carries what was learned last time' : ''}`);
  const until = runs.find((r) => r.at > run.at)?.at || Infinity;
  for (const r of rows.filter((x) => x.at > run.at && x.at < until)) {
    if (r.role === 'bot' && !r.side) console.log(`  reply ${at(r.at)}: ${String(r.text || '').replace(/\s+/g, ' ').slice(0, 160)}`);
    if (r.role === 'commitment' && r.origin === run.id) console.log(`  COMMITMENT ${r.id}: "${r.words}" -> ${r.state}${r.by ? ` by ${r.by}` : ''}${r.evidence ? `, evidence: ${r.evidence}` : ''}${r.reason ? `, reason: ${r.reason}` : ''}${r.card ? `, card ${r.card}` : ''}, wakes ${r.wakes || 0}`);
    if (r.entry === 'waiting' && /^\[Commitment /.test(r.words || '')) console.log(`  wake ${at(r.at)}: ${r.state}`);
    if (r.role === 'stuck' && r.commitment) console.log(`  SHOWN TO HIM ${at(r.at)}: ${r.text}`);
  }
}
const routine = JSON.parse(fs.readFileSync(path.join(config, 'routines.json'), 'utf8')).routines.find((r) => r.id === routineId);
console.log(`\nROUTINE ${routineId}: lastResult ${JSON.stringify(routine?.lastResult)}${routine?.editedAt ? `, edited ${at(routine.editedAt)}` : ', never edited'}`);
console.log(`  text: ${String(routine?.text || '').slice(0, 300)}`);
