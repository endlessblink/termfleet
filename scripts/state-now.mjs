#!/usr/bin/env node
// Real-time state: reads each bot's live chat record and helpers, and says what is happening NOW — never a 3-hour snapshot.
// Noam, 9 Nov (R-25715): "you need a way to assess the state in real time".  Read-only.
//   node scripts/state-now.mjs [minutes]     (default: the last 60 minutes)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chatStore, onRecord } from '../termcontrol/bridge/chat-store.mjs';

const cfg = process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
// A bot without a chat yet has no rows; a chat that cannot be read is said, never shown as a quiet one.
const tail = (folder, n = 400) => { if (!onRecord(folder) && !fs.existsSync(path.join(folder, 'chat.jsonl'))) return []; return chatStore(folder).text().split('\n').filter(Boolean).slice(-n).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); };
const ago = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)}m` : `${(s / 3600).toFixed(1)}h`; };

/** Pure. One bot's live picture from its chat rows (newest last) and helpers. */
export function botNow({ name, rows = [], helpers = [], now = Date.now(), windowMs = 3_600_000 } = {}) {
  const recent = rows.filter((r) => now - Number(r.at) <= windowMs);
  const lastOwner = [...rows].reverse().find((r) => r.role === 'user' || r.role === 'owner');
  const lastAnswer = lastOwner ? rows.find((r) => Number(r.at) > Number(lastOwner.at) && ['assistant', 'bot', 'reply', 'answer'].includes(r.role)) : null;
  const lastActivity = rows.length ? rows[rows.length - 1] : null;
  const waitingOnBot = lastOwner && !lastAnswer ? now - Number(lastOwner.at) : 0;
  return {
    name,
    rowsInWindow: recent.length,
    lastOwnerAgo: lastOwner ? now - Number(lastOwner.at) : null,
    unanswered: Boolean(lastOwner && !lastAnswer),
    waitingOnBotMs: waitingOnBot,
    lastActivityAgo: lastActivity ? now - Number(lastActivity.at) : null,
    lastActivityText: lastActivity ? String(lastActivity.text || lastActivity.role).slice(0, 70) : '',
    helpers: helpers.length,
  };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  const minutes = Number(process.argv[2]) || 60;
  const now = Date.now();
  console.log(`State now (${new Date(now).toTimeString().slice(0, 5)}), looking at the last ${minutes} min`);
  const botsDir = path.join(cfg, 'bots');
  const lines = [];
  for (const id of fs.existsSync(botsDir) ? fs.readdirSync(botsDir) : []) {
    const bot = readJson(path.join(botsDir, id, 'bot.json'));
    if (!bot) continue;
    let rows; try { rows = tail(path.join(botsDir, id)); } catch (error) { lines.push(`- ${bot.name || id}: CHAT NOT READABLE (${String(error.message || error).slice(0, 120)})`); continue; }
    const s = botNow({ name: bot.name || id, rows, helpers: readJson(path.join(botsDir, id, 'helpers.json')) || [], now, windowMs: minutes * 60_000 });
    if (!s.rowsInWindow && !s.unanswered) continue;
    lines.push(`- ${s.name}: ${s.rowsInWindow} chat rows; last activity ${ago(s.lastActivityAgo)} ago ("${s.lastActivityText}"); ${s.unanswered ? `YOUR LAST MESSAGE (${ago(s.lastOwnerAgo)} ago) HAS NO ANSWER YET` : 'your last message was answered'}; ${s.helpers} helper(s)`);
  }
  console.log(lines.length ? lines.join('\n') : '- no bot chat activity in that window');
  for (const [label, file] of [['status audit', 'status-truth.json'], ['unasked-terminal audit', 'unasked-terminals.json'], ['3-hour sweep', 'what-i-found.json']]) {
    const a = readJson(path.join(cfg, file));
    console.log(`- ${label}: ${a ? `last written ${ago(now - Number(a.at))} ago` : 'never written'}`);
  }
}
