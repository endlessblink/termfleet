#!/usr/bin/env node
// node scripts/link-check.mjs [--json]   (S2.24, read-only)
// Checks canonical pending dispatch obligations; passive observations never imply permission.
// Only LOST raises an alert. Missing coverage is unknown (exit 2), never CLEAN.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readBotJson } from '../termcontrol/bridge/provider-state.mjs';
import { pendingChatQuestions } from '../termcontrol/bridge/continuation-review-observer.mjs';
import { chatStore } from '../termcontrol/bridge/chat-store.mjs';
import { helperEventId } from '../termcontrol/bridge/helper-completions.mjs';

const freshHost = (host, now) => Number.isSafeInteger(now) && host?.version === 1 && Number.isSafeInteger(host.observedAt)
  && host.observedAt <= now && now - host.observedAt <= 90_000
  && typeof host.paused === 'boolean' && typeof host.draining === 'boolean';

export function classifyEvent(event, bot, chat, { now, host } = {}) {
  if (!['observed', 'pending'].includes(event?.state)) return null;
  const parent = event.parentIdentity;
  if (!parent || !parent.ownerMessageId || !parent.generationId || !parent.provider) return 'unknown-parent';
  if (parent.generationId !== bot.generationId) return 'stale-generation';
  if (parent.provider !== (bot.active || bot.provider)) return 'stale-provider';
  if (event.executionCancelled || event.continuation?.state === 'cancelled') return 'held-cancelled';
  if ((parent.stopId ?? null) !== (bot.coordinationReportStopId ?? null)) return 'stale-stop';
  const lastOwner = [...chat].reverse().find((r) => r.role === 'operator');
  if (lastOwner?.id !== parent.ownerMessageId) return 'stale-newer-message';
  if (lastOwner.deleted) return 'held-cancelled';
  if (bot.blocked || bot.retry || bot.providerSwitch || bot.failedProviderSwitch) return 'held-bot-blocked';
  if (bot.paused || bot.inflight) return 'held-bot-busy';
  if (pendingChatQuestions(chat).length) return 'held-question';
  if (event.state === 'observed') return 'held-observation-only';
  if (event.identity?.kind && event.identity.kind !== 'completion') return 'held-noncompletion';
  if (['blocked','unknown','superseded','reassigned','resolved','continuing'].includes(event.continuation?.state)) return 'held-continuation';
  if (!freshHost(host, now)) return 'unknown-host';
  if (host.paused || host.draining) return 'held-automatic';
  if (!Number.isSafeInteger(event.at) || event.at > now) return 'unknown-event-time';
  if (now - event.at < 120_000) return 'held-grace';
  return 'lost';
}

export function checkBot(bot, chat, options) {
  const counts = {};
  const lost = [];
  for (const [key, event] of Object.entries(bot.helperEvents || {})) {
    const kind = classifyEvent(event, bot, chat, options);
    if (!kind) continue;
    counts[kind] = (counts[kind] || 0) + 1;
    if (kind === 'lost') lost.push(key);
  }
  return { counts, lost };
}

/** Canonical stores only; no Bots construction, replay, repair or notification. */
export function scanHelperLinks(root, options = {}) {
  const bots = [], unknown = [];
  if (!freshHost(options.host, options.now)) unknown.push('host-observation-unavailable');
  let entries, providerBytes = null;
  const providerFile = path.join(root, 'provider-state.json');
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
    if (fs.existsSync(providerFile)) {
      providerBytes = fs.readFileSync(providerFile, 'utf8');
      const state = JSON.parse(providerBytes);
      if (!state || typeof state !== 'object' || Array.isArray(state)
        || state.bots != null && (typeof state.bots !== 'object' || Array.isArray(state.bots))) throw Error('Invalid provider state');
    }
  } catch { return { coverage: 'unknown', lostTotal: 0, bots, unknown: ['canonical-stores-unavailable'] }; }
  for (const entry of entries.filter(entry => entry.isDirectory())) {
    try {
      const folder = path.join(root, entry.name), botFile = path.join(folder, 'bot.json');
      const botBytes = fs.readFileSync(botFile, 'utf8'), bot = readBotJson(folder), chatBytes = chatStore(folder).text();
      const chat = chatBytes.split('\n').filter(Boolean).map(line => JSON.parse(line));
      if (!bot || typeof bot !== 'object' || Array.isArray(bot) || bot.id !== entry.name
        || !bot.generationId || !(bot.active || bot.provider) || !chat.every(row => row && typeof row === 'object' && !Array.isArray(row))
        || bot.helperEvents != null && (typeof bot.helperEvents !== 'object' || Array.isArray(bot.helperEvents))) throw Error('Invalid canonical bot');
      for (const [key,event] of Object.entries(bot.helperEvents || {})) {
        if (!event || typeof event !== 'object' || Array.isArray(event)
          || !['observed','pending','delivered','held','cancelled','executing','unresolved'].includes(event.state)) throw Error('Invalid event');
        if (['observed','pending'].includes(event.state) && (!event.identity || event.identity.botId !== bot.id
          || !['botId','paneId','incarnation','provider','sessionId','turnId','kind'].every(field => typeof event.identity[field] === 'string' && event.identity[field])
          || helperEventId(event.identity) !== key || typeof event.queueText !== 'string' || !event.queueText)) throw Error('Invalid dispatch identity');
      }
      const result = checkBot(bot, chat, options);
      if (fs.readFileSync(botFile, 'utf8') !== botBytes || chatStore(folder).text() !== chatBytes) throw Error('Concurrent canonical write');
      if (Object.keys(result.counts).some(key => key.startsWith('unknown-'))) unknown.push(entry.name);
      bots.push({ id: bot.id, bot: bot.name || bot.id, ...result });
    } catch { unknown.push(entry.name); }
  }
  try {
    const after = fs.existsSync(providerFile) ? fs.readFileSync(providerFile, 'utf8') : null;
    if (after !== providerBytes) throw Error('Concurrent provider write');
  } catch { return { coverage: 'unknown', lostTotal: 0, bots: [], unknown: [...unknown, 'provider-state-changed'] }; }
  return { coverage: unknown.length ? 'unknown' : 'complete', lostTotal: bots.reduce((sum, bot) => sum + bot.lost.length, 0), bots, unknown };
}

if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href) {
  const root = process.env.TC_BOTS_HOME || path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config/termcontrol'), 'bots');
  let host;
  try { host = JSON.parse(fs.readFileSync(path.join(path.dirname(root), 'health/bridge-heartbeat.json'), 'utf8')).helperLinks; } catch { /* coverage remains unknown */ }
  const result = scanHelperLinks(root, { now: Date.now(), host });
  if (process.argv.includes('--json')) console.log(JSON.stringify(result));
  else { for (const o of result.bots) console.log(`${o.bot}\t${JSON.stringify(o.counts)}${o.lost.length ? `\tLOST ${o.lost.join(',')}` : ''}`); console.log(result.coverage === 'unknown' ? 'Helper monitoring coverage is unknown; no clean result is established.' : result.lostTotal ? `LOST: ${result.lostTotal}` : 'No eligible pending helper dispatch is lost.'); }
  process.exit(result.coverage === 'unknown' ? 2 : result.lostTotal ? 1 : 0);
}
