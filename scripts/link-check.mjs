#!/usr/bin/env node
// node scripts/link-check.mjs [--json]   (S2.24, read-only)
// Checks the references between a bot's own stores: a helper event still waiting (observed/pending) is either
// held on purpose (its parent chat generation, provider or owner message has moved on: stale, not lost) or LOST (parent still matches, never delivered).
// Only LOST raises a flag, so the red notice never fires on held-by-design events. Exit 1 when anything is lost.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readBotJson } from '../termcontrol/bridge/provider-state.mjs';

export function classifyEvent(event, bot, chat) {
  if (!['observed', 'pending'].includes(event?.state)) return null;
  const parent = event.parentIdentity;
  if (!parent || !parent.ownerMessageId) return 'stale-no-parent';
  if (parent.generationId !== bot.generationId) return 'stale-generation';
  if (parent.provider !== (bot.active || bot.provider)) return 'stale-provider';
  const lastOwner = [...chat].reverse().find((r) => r.role === 'operator');
  if (lastOwner?.id !== parent.ownerMessageId) return 'stale-newer-message';
  if (bot.blocked || bot.retry || bot.providerSwitch || bot.failedProviderSwitch) return 'held-bot-blocked';
  return 'lost';
}

export function checkBot(bot, chat) {
  const counts = {};
  const lost = [];
  for (const [key, event] of Object.entries(bot.helperEvents || {})) {
    const kind = classifyEvent(event, bot, chat);
    if (!kind) continue;
    counts[kind] = (counts[kind] || 0) + 1;
    if (kind === 'lost') lost.push(key.slice(0, 12));
  }
  return { counts, lost };
}

if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href) {
  const root = path.join(process.env.TC_BOTS_HOME || path.join(os.homedir(), '.config/termcontrol/bots'));
  let lostTotal = 0; const out = [];
  for (const id of fs.readdirSync(root)) {
    let bot, chat;
    try { bot = readBotJson(path.join(root, id)); chat = fs.readFileSync(path.join(root, id, 'chat.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { continue; }
    const r = checkBot(bot, chat);
    if (Object.keys(r.counts).length) out.push({ bot: bot.name, ...r });
    lostTotal += r.lost.length;
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify({ lostTotal, bots: out }));
  else { for (const o of out) console.log(`${o.bot}\t${JSON.stringify(o.counts)}${o.lost.length ? `\tLOST ${o.lost.join(',')}` : ''}`); console.log(lostTotal ? `LOST: ${lostTotal}` : 'No helper event is lost; waiting ones are held on purpose.'); }
  process.exit(lostTotal ? 1 : 0);
}
