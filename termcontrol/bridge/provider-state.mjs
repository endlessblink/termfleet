import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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
  const empty = () => ({ version: 1, limits: {}, usage: {}, alerts: {} });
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
  const update = (fn) => { const s = read(); const out = fn(s) || s; write(out); return out; };
  return {
    file,
    read,
    limits: () => read().limits,
    setLimit: (provider, entry) => update((s) => { s.limits[provider] = entry; return s; }).limits[provider],
    usage: (provider) => read().usage[provider] || null,
    /** Keep the reading with the newest observedAt; a missing window is filled from the previous reading while it is fresh. */
    setUsage: (provider, record) => update((s) => { const old = s.usage[provider]; if (!old || (record.observedAt || 0) >= (old.observedAt || 0)) s.usage[provider] = record; return s; }).usage[provider],
    alerts: () => read().alerts,
    setAlerts: (alerts) => update((s) => { s.alerts = alerts; return s; }).alerts,
  };
}
