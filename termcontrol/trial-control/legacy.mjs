import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { botClosePlan, removeBot } from '../bridge/bot-close.mjs';
import { TRIAL_BOT_ID as id } from './switch.mjs';

/** Scoped admission around the actual old store. No terminal close is allowed. */
export function legacyAdapter({ bots, routines, blocksOld, helperClosed = () => false, history, historyRequired = () => true }) {
  const privilege = new AsyncLocalStorage();
  const blocked = botId => botId === id && !privilege.getStore() && blocksOld();
  const original = Object.fromEntries(['read', 'write', 'append', 'restore'].map(name => [name, bots[name].bind(bots)]));
  bots.read = botId => blocked(botId) ? null : original.read(botId);
  bots.write = bot => { if (blocked(bot.id)) throw Error('Trial owns this bot'); return original.write(bot); };
  bots.append = (botId, ...args) => {
    if (blocked(botId)) throw Error('Trial owns this bot');
    const entry = original.append(botId, ...args);
    if (botId === id && privilege.getStore()) history?.recordAudit(entry);
    return entry;
  };
  bots.restore = botId => blocked(botId) ? { ok: false, error: 'Switch the trial off first' } : original.restore(botId);
  const authorized = action => privilege.run(true, action);
  const settings = () => ({ routines: structuredClone(routines.forPane(`bot:${id}`)), watches: structuredClone(bots.watches(id)), bot: structuredClone(original.read(id)) });
  function inspect() {
    const active = existsSync(bots.folder(id));
    const archived = existsSync(join(bots.dir, 'archived', id));
    const bot = original.read(id);
    let archivedBot = null;
    if (archived) { try { archivedBot = JSON.parse(readFileSync(join(bots.dir, 'archived', id, 'bot.json'), 'utf8')); } catch { /* identity stays unverified */ } }
    const summary = active ? bots.summary(id) : null;
    let enrolled = [], helperListVerified = true;
    if (active) {
      try { enrolled = JSON.parse(readFileSync(join(bots.folder(id), 'helpers.json'), 'utf8')); if (!Array.isArray(enrolled)) throw Error('Invalid enrollment'); }
      catch (error) { if (error.code !== 'ENOENT') helperListVerified = false; }
    }
    // Display helpers() is capped to twenty; ownership must inspect all enrollments.
    const helpers = enrolled.filter(helper => !helper.followed && !helperClosed(helper));
    const busy = bots.running.has(id) || !!bots.sides?.get(id)?.busy || bots.continuationReviews?.has(id) === true || bots.verifyingProviders?.has(id) === true || bots.busyOwnerAdmissions?.has(id) === true || !!bot?.inflight;
    const claims = [bot?.agentTask, bot?.ownerTaskReturn, ...Object.values(bot?.ownerAssignments || {}).map(record => record.claim)];
    let steering = false;
    try { steering = readdirSync(join(bots.folder(id), 'steer')).length > 0; } catch (error) { if (error.code !== 'ENOENT') helperListVerified = false; }
    const pending = Object.values(bot?.helperEvents || {}).some(event => ['observed', 'pending'].includes(event.state) || (event.state === 'delivered' && event.continuation?.attempts === 0 && !['resolved', 'superseded', 'reassigned'].includes(event.continuation.state))) || claims.some(claim => ['granted', 'claimed'].includes(claim?.helperReturn?.state)) || bot?.ownerTaskIntake?.state === 'pending' || steering;
    const queued = Math.max(summary?.queued || 0, bots.queues.get(id)?.length || 0) + (bot?.queued?.length || 0) + (bot?.blocked?.queued?.length || 0) + (bots.waitedFor?.get(id)?.length || 0) + (bots.sides?.get(id)?.pending?.length || 0) + (bot?.unresolvedHelperTurns?.length || 0) + (bot?.retry ? 1 : 0) + (bot?.providerSwitch || bot?.failedProviderSwitch ? 1 : 0) + (pending ? 1 : 0);
    const identity = active ? bot : archivedBot;
    const verified = helperListVerified && identity?.id === id && identity?.name === 'health-coach_dev' && (!active || !history || !historyRequired() || history.matches());
    const refuses = !active && !!bots.send(id, '').error && routines.forPane(`bot:${id}`).every(row => !row.enabled) && (archivedBot?.watches || []).every(watch => watch.paused);
    return { verified, active, archived, refuses, busy: !!busy, queued, helpers, settings: active ? settings() : { routines: [], watches: [] } };
  }
  return {
    inspectOld: () => authorized(inspect),
    archiveOld: () => authorized(async () => {
      const state = inspect();
      if (!state.active || state.archived || state.busy || state.queued || state.helpers.length) throw Error('Old bot is not exclusively idle');
      const bot = bots.summary(id);
      const plan = botClosePlan({ bot, routines: routines.forPane(`bot:${id}`), watches: bots.watches(id) });
      if (plan.items.some(item => ['terminal', 'terminal-absence', 'turn'].includes(item.kind))) throw Error('Transfer would touch a terminal');
      return removeBot({ bot, plan, bots, routines, requestClose: async () => { throw Error('Trial transfer never closes terminals'); } });
    }),
    restoreOld: () => authorized(() => bots.restore(id)),
    restoreSettings: saved => authorized(() => {
      const bot = original.read(id); if (!bot || saved.bot?.id !== id) throw Error('Old bot snapshot missing');
      routines.load();
      // Only this bot's saved rows are restored; other bots retain current settings.
      routines.data.routines = [...routines.data.routines.filter(row => row.pane !== `bot:${id}`), ...structuredClone(saved.routines)];
      routines.save();
      bots.write(structuredClone(saved.bot));
      return { ok: true };
    }),
  };
}
