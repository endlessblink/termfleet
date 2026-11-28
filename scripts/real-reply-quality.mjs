#!/usr/bin/env node
// node scripts/real-reply-quality.mjs --since "2026-11-01T18:00" [--bot <name>]
// "Fixed" means fixed in Noam's real chats: this reads the saved chats (read-only) and counts, per bot, what he would have hit:
// replies that break the reply contract (language, length, labels, ids, errands, plumbing talk, empty result reports),
// finished agents with no message to him within 10 minutes, and request lines that only echo his own messages.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scoreChat } from './lib/score-chat.mjs';
import { chatStore, parseLines } from '../termcontrol/bridge/chat-store.mjs';

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const since = arg('--since') ? new Date(arg('--since')).getTime() : Date.now() - 24 * 3600_000;
const only = arg('--bot');
const until = arg('--until') ? new Date(arg('--until')).getTime() : Date.now();
const root = path.join(os.homedir(), '.config/termcontrol/bots');
const rows = [];
for (const id of fs.readdirSync(root)) {
  const dir = path.join(root, id);
  let bot; try { bot = JSON.parse(fs.readFileSync(path.join(dir, 'bot.json'), 'utf8')); } catch { continue; }
  if (only && !String(bot.name).toLowerCase().includes(only.toLowerCase())) continue;
  let chat;
  try { chat = parseLines(chatStore(dir).text()); }
  catch (error) { if (fs.existsSync(path.join(dir, 'chat-store.json'))) { console.error(`The record of ${bot.name} could not be read, so nothing is scored: ${error.message}`); process.exit(1); } continue; }
  const stats = scoreChat(chat, { since, until, name: bot.name });
  try {
    const helpers = JSON.parse(fs.readFileSync(path.join(dir, 'helpers.json'), 'utf8')).filter((h) => Number(h.at) >= since && Number(h.at) <= until);
    const byPane = new Map();
    for (const h of helpers) byPane.set(h.paneId, [...(byPane.get(h.paneId) || []), Number(h.at)]);
    for (const times of byPane.values()) { times.sort((a, b) => a - b); if (times.length >= 3 && times.at(-1) - times[0] <= 20 * 60_000) stats.pileup++; }
  } catch { /* no helpers */ }
  if (stats.replies || stats.silentAfterFinish || stats.pileup) rows.push(stats);
}
const cols = ['bot', 'replies', 'long', 'language', 'labels', 'ids', 'errand', 'plumbing', 'empty', 'silentAfterFinish', 'noEta', 'inventedLimit', 'pileup'];
console.log(cols.join('\t'));
for (const r of rows) console.log(cols.map((c) => r[c] ?? 0).join('\t'));
const total = Object.fromEntries(cols.slice(1).map((c) => [c, rows.reduce((n, r) => n + (r[c] || 0), 0)]));
console.log(['TOTAL', ...cols.slice(1).map((c) => total[c])].join('\t'));
const bad = cols.slice(2).reduce((n, c) => n + total[c], 0);
console.log(`\nThings Noam would have hit: ${bad} of ${total.replies} replies (long ${total.long}, wrong language ${total.language}, English labels ${total.labels}, ids ${total.ids}, errands ${total.errand}, tracking talk ${total.plumbing}, empty reports ${total.empty}); finished agents never reported: ${total.silentAfterFinish}; ETA asked but no minutes ${total.noEta}; limits he never set ${total.inventedLimit}; agents given 3+ instructions within 20 min ${total.pileup}`);
