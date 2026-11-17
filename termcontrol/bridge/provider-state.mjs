import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {withFileMutationLock} from '../../scripts/lib/helper-history.mjs';
import { readBotState } from './bot-stores.mjs';

/**
 * D96 / S2.12: provider facts have ONE home. Before this, the same facts lived in provider-health.json, usage/claude.json,
 * usage-alerts.json and fields of bot.json, each with its own writer, and they disagreed (31 Oct outages).
 * One file, one module, atomic writes; everything reads and writes through here.
 *   limits  — which plan is limited or refused, and until when          (was provider-health.json)
 *   usage   — newest plan-usage reading per provider and where it came from (was usage/claude.json, written by two sources)
 *   alerts  — which 80%/85% notes were already sent                     (was usage-alerts.json)
 * The launch latch and owner grant still live in the launch policy; they move here in the next S2.12 step.
 */
export const stateFile = () => process.env.TC_PROVIDER_STATE_FILE || path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'bots', 'provider-state.json');

export function createProviderState({ file = stateFile(), legacyHealthFile = path.join(path.dirname(file), 'provider-health.json') } = {}) {
  const empty = () => ({ version: 1, limits: {}, usage: {}, alerts: {}, latch: null, ownerGrant: null, bots: {}, live: {} });
  const read = () => {
    try { const s = JSON.parse(fs.readFileSync(file, 'utf8')); return { ...empty(), ...s }; } catch { /* first use */ }
    // one-time import of the old health file, so no limit is forgotten by the move
    try { return { ...empty(), limits: JSON.parse(fs.readFileSync(legacyHealthFile, 'utf8')) || {} }; } catch { return empty(); }
  };
  const write = (state) => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  // Several processes (the bridge, agents launching Claude) write here, so a change is read-modify-write under a short lock.
  const update = (fn) => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    // Every update rewrites the selected provider identity too. Coordinate with
    // native launch even when this particular update only changes usage.
    return withFileMutationLock(file,()=>updateLegacy(fn),{waitForWriter:true});
  };
  const updateLegacy = (fn) => {
    const lock = `${file}.lock`; let held = false;
    for (let i = 0; i < 200 && !held; i++) {
      try { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); fs.mkdirSync(lock); held = true; }
      catch (e) {
        if (e.code !== 'EEXIST') break;
        try { if (Date.now() - fs.statSync(lock).mtimeMs > 5000) fs.rmSync(lock, { recursive: true, force: true }); } catch { /* gone */ }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
    }
    try { const s = read(); const out = fn(s) || s; write(out); return out; }
    finally { if (held) try { fs.rmdirSync(lock); } catch { /* released */ } }
  };
  return {
    file,
    read,
    limits: () => read().limits,
    setLimit: (provider, entry) => update((s) => { s.limits[provider] = entry; return s; }).limits[provider],
    usage: (provider) => read().usage[provider] || null,
    /** Keep the reading with the newest observedAt; a missing window is filled from the previous reading while it is fresh. */
    setUsage: (provider, record) => update((s) => { const old = s.usage[provider]; if (!old || (record.observedAt || 0) >= (old.observedAt || 0)) s.usage[provider] = record; return s; }).usage[provider],
    /** The launch policy's 85% memory and Noam's Allow grant (D86); were claude-latch.json and owner-grant.json. */
    latch: () => read().latch,
    setLatch: (latch) => update((s) => { s.latch = latch; return s; }).latch,
    ownerGrant: () => read().ownerGrant,
    setOwnerGrant: (grant) => update((s) => { s.ownerGrant = grant; return s; }).ownerGrant,
    /** Per-bot provider fields (provider, active, fallback, model, sessions, switch state); see PROVIDER_FIELDS in bots.mjs. */
    bot: (id) => read().bots?.[id] || null,
    setBot: (id, fields) => update((s) => { s.bots = { ...(s.bots || {}), [id]: fields }; return s; }).bots[id],
    /** The model each bot actually ran on last (reported by the run itself); display only. */
    live: (id) => read().live?.[id] || null,
    /** A run that reports its model is also the newest good reading of that provider (D11): its time is kept per provider. */
    setLive: (id, entry) => update((s) => { s.live = { ...(s.live || {}), [id]: entry }; if (entry?.provider && entry.at) s.readings = { ...(s.readings || {}), [entry.provider]: { at: entry.at } }; return s; }).live[id],
    reading: (provider) => read().readings?.[provider] || null,
    alerts: () => read().alerts,
    setAlerts: (alerts) => update((s) => { s.alerts = alerts; return s; }).alerts,
  };
}

// The fields of a bot that say which provider runs it and how it got there (S2.12). Their one home is provider-state.json,
// kept next to the bot folders (<bots>/provider-state.json). Anything that reads a bot.json straight from disk calls this.
export const PROVIDER_FIELDS = ['provider', 'active', 'fallback', 'model', 'effort', 'sessions', 'providerSwitch', 'lastProviderSwitch', 'handover', 'codexBrief'];
export function overlayProviderFields(bot, folder) {
  if (!bot || typeof bot !== 'object') return bot;
  let kept = null;
  try { kept = JSON.parse(fs.readFileSync(path.join(path.dirname(folder), 'provider-state.json'), 'utf8')).bots?.[bot.id || path.basename(folder)] || null; } catch { /* none yet: the file's own values stand */ }
  if (kept) for (const key of PROVIDER_FIELDS) { if (key in kept) bot[key] = kept[key]; else delete bot[key]; }
  return bot;
}
// S2.24: the rest of a bot's state is joined from its separate stores (bot-stores.mjs), so this is still the whole bot.
export const readBotJson = (folder) => overlayProviderFields(readBotState(folder), folder);
