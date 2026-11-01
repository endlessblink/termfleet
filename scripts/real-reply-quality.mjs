#!/usr/bin/env node
// node scripts/real-reply-quality.mjs --since "2026-11-01T18:00" [--bot <name>]
// "Fixed" means fixed in Noam's real chats: this reads the saved chats (read-only) and counts, per bot, what he would have hit:
// replies that break the reply contract (language, length, labels, ids, errands, plumbing talk, empty result reports),
// finished agents with no message to him within 10 minutes, and request lines that only echo his own messages.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { replyProblem } from '../termcontrol/bridge/reply-contract.mjs';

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
  let chat; try { chat = fs.readFileSync(path.join(dir, 'chat.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { continue; }
  const stats = { bot: bot.name, replies: 0, long: 0, language: 0, labels: 0, ids: 0, errand: 0, plumbing: 0, empty: 0, silentAfterFinish: 0, noEta: 0, inventedLimit: 0, pileup: 0 };
  let owner = '';
  chat.forEach((m, i) => {
    if (m.role === 'operator') owner = m.text || '';
    if (Number(m.at) < since || Number(m.at) > until) return;
    // Cases 13, 17 (docs/design/complaint-cases.md): he asked for an ETA and the next reply has no minutes; a hand-off carries a limit he never set.
    if (m.role === 'operator' && /\b(?:eta|how long|how much longer|when will)\b|כמה זמן|מתי יסתיים|מתי זה/i.test(m.text || '')) {
      const next = chat.slice(i + 1).find((x) => x.role === 'bot' && x.text);
      if (next && !/\d+\s*(?:min|minute|דק)/i.test(next.text) && !/דקות|minutes?/i.test(next.text)) stats.noEta++;
    }
    if (m.role === 'handoff' && /\b(?:read[- ]only|no install|do not install|without installing|first pass|smaller folder only)\b/i.test(m.text || '') && !/\b(?:read[- ]only|no install|first pass|smaller)\b/i.test(owner)) stats.inventedLimit++;
    if (m.role === 'bot' && m.text && !m.duplicate) {
      stats.replies++;
      const p = replyProblem(owner, m.text);
      if (p) stats[p.kind] = (stats[p.kind] || 0) + 1;
    }
    if (m.role === 'event' && /^[a-f0-9]{64}$/.test(m.helperEventId || '')) {
      const answered = chat.slice(i + 1).find((x) => x.role === 'bot' && x.text && Number(x.at) - Number(m.at) <= 10 * 60_000);
      if (!answered && Date.now() - Number(m.at) > 10 * 60_000) stats.silentAfterFinish++;
    }
  });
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
