import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, readFileSync, readdirSync, mkdirSync, cpSync, rmSync, writeFileSync, renameSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { botClosePlan, removeBot } from '../bridge/bot-close.mjs';
import { TRIAL_BOT_ID, RESTORED_AUTHORITY_FIELDS, applyRestoredAuthority } from './switch.mjs';

function syncTree(directory, expected = directory) {
  const entries = readdirSync(directory, { withFileTypes: true });
  if (JSON.stringify(entries.map(entry => entry.name).sort()) !== JSON.stringify(readdirSync(expected).sort())) throw Error('Old chat backup does not match');
  for (const entry of entries) {
    const path = join(directory, entry.name), source = join(expected, entry.name);
    if (entry.isDirectory()) syncTree(path, source);
    else if (entry.isFile()) {
      if (!readFileSync(path).equals(readFileSync(source))) throw Error('Old chat backup bytes do not match');
      const fd = openSync(path, 'r'); try { fsyncSync(fd); } finally { closeSync(fd); }
    } else throw Error('Old chat backup contains an unsupported file');
  }
  const fd = openSync(directory, 'r'); try { fsyncSync(fd); } finally { closeSync(fd); }
}

/** Scoped admission around the actual old store. No terminal close is allowed. */
export function legacyAdapter({ botId: id = TRIAL_BOT_ID, botName = 'health-coach_dev', bots, routines, blocksOld, helperClosed = () => false, history, historyRequired = () => true, transactionDirectory }) {
  const privilege = new AsyncLocalStorage();
  const blocked = botId => botId === id && !privilege.getStore() && blocksOld();
  const original = Object.fromEntries(['read', 'write', 'append', 'restore'].map(name => [name, bots[name].bind(bots)]));
  bots.read = botId => blocked(botId) ? null : original.read(botId);
  bots.write = (bot, ...args) => { if (blocked(bot.id)) throw Error('Trial owns this bot'); return original.write(bot, ...args); };
  bots.append = (botId, ...args) => {
    if (blocked(botId)) throw Error('Trial owns this bot');
    const entry = original.append(botId, ...args);
    if (botId === id && privilege.getStore()) history?.recordAudit(entry);
    return entry;
  };
  bots.restore = botId => blocked(botId) ? { ok: false, error: 'Switch the trial off first' } : original.restore(botId);
  const authorized = action => privilege.run(true, action);
  const settings = () => ({ routines: structuredClone(routines.forPane(`bot:${id}`)), watches: structuredClone(bots.watches(id)), bot: structuredClone(original.read(id)) });
  function inspect({ allowObserved = false } = {}) {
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
    const pending = Object.values(bot?.helperEvents || {}).some(event => (event.state === 'pending' || (event.state === 'observed' && !allowObserved)) || (event.state === 'delivered' && event.continuation?.attempts === 0 && !['resolved', 'superseded', 'reassigned'].includes(event.continuation.state))) || claims.some(claim => ['granted', 'claimed'].includes(claim?.helperReturn?.state)) || bot?.ownerTaskIntake?.state === 'pending' || steering;
    const queued = Math.max(summary?.queued || 0, bots.queues.get(id)?.length || 0) + (bot?.queued?.length || 0) + (bot?.blocked?.queued?.length || 0) + (bots.waitedFor?.get(id)?.length || 0) + (bots.sides?.get(id)?.pending?.length || 0) + (bot?.unresolvedHelperTurns?.length || 0) + (bot?.retry ? 1 : 0) + (bot?.providerSwitch || bot?.failedProviderSwitch ? 1 : 0) + (pending ? 1 : 0);
    const waitingReasons = [
      [summary?.queued || bots.queues.get(id)?.length || bot?.queued?.length, 'The old chat has messages waiting to be answered.'],
      [bot?.blocked?.queued?.length, 'The old chat has blocked messages waiting.'],
      [bots.waitedFor?.get(id)?.length, 'The old chat is waiting for another reply.'],
      [bots.sides?.get(id)?.pending?.length, 'A side conversation still has waiting work.'],
      [bot?.unresolvedHelperTurns?.length, 'A helper turn still needs to be settled.'],
      [bot?.retry, 'The old chat has a reply waiting to be retried.'],
      [bot?.providerSwitch || bot?.failedProviderSwitch, 'A change of assistant still needs to be settled.'],
      [Object.values(bot?.helperEvents || {}).some(event => event.state === 'pending' || (!allowObserved && event.state === 'observed')), 'A helper result is still waiting to be handled.'],
      [Object.values(bot?.helperEvents || {}).some(event => event.state === 'delivered' && event.continuation?.attempts === 0 && !['resolved', 'superseded', 'reassigned'].includes(event.continuation.state)), 'A delivered helper result still needs a follow-up.'],
      [claims.some(claim => ['granted', 'claimed'].includes(claim?.helperReturn?.state)), 'A previous handoff is still waiting to return. Settle it before starting.'],
      [bot?.ownerTaskIntake?.state === 'pending', 'An accepted task is still waiting to be handled.'],
      [steering, 'An instruction to the old chat is still waiting to be handled.'],
    ].filter(([waiting]) => !!waiting).map(([, reason]) => reason);
    const identity = active ? bot : archivedBot;
    const verified = helperListVerified && identity?.id === id && identity?.name === botName && (!active || !history || !historyRequired() || history.matches());
    const refuses = !active && !!bots.send(id, '').error && routines.forPane(`bot:${id}`).every(row => !row.enabled) && (archivedBot?.watches || []).every(watch => watch.paused);
    return { verified, active, archived, refuses, busy: !!busy, queued, waitingReasons, helpers, settings: active ? settings() : { routines: [], watches: [] } };
  }
  return {
    inspectOld: options => authorized(() => inspect(options)),
    beginTransfer: () => authorized(() => {
      if (!transactionDirectory) throw Error('Transfer backup directory is required');
      const transaction = join(transactionDirectory, `old-${randomUUID()}`);
      mkdirSync(transaction, { recursive: true, mode: 0o700 });
      cpSync(bots.folder(id), join(transaction, 'bot'), { recursive: true });
      writeFileSync(join(transaction, 'routines.json'), JSON.stringify(settings().routines), { mode: 0o600 });
      syncTree(join(transaction, 'bot'), bots.folder(id));
      syncTree(transaction);
      const parent = openSync(transactionDirectory, 'r'); try { fsyncSync(parent); } finally { closeSync(parent); }
      return transaction;
    }),
    rollbackTransfer: transaction => authorized(() => {
      // Admission remains closed throughout rollback. Only this bot's directory
      // and routine rows are restored; other bots keep their current state.
      const savedRoutines = JSON.parse(readFileSync(join(transaction, 'routines.json'), 'utf8'));
      const backup = join(transaction, 'bot');
      if (JSON.parse(readFileSync(join(backup, 'bot.json'), 'utf8')).id !== id) throw Error('Transfer backup identity mismatch');
      // Complete and verify the restore before displacing either old directory.
      // A failed copy leaves both directories exactly where they were.
      const staged = join(bots.dir, `.trial-restore-${randomUUID()}`);
      const displaced = [];
      try {
        cpSync(backup, staged, { recursive: true });
        syncTree(staged, backup);
        for (const path of [bots.folder(id), join(bots.dir, 'archived', id)]) if (existsSync(path)) {
          const aside = `${path}.trial-rollback-${randomUUID()}`;
          renameSync(path, aside); displaced.push({ path, aside });
        }
        renameSync(staged, bots.folder(id));
      } catch (error) {
        for (const { path, aside } of displaced.reverse()) if (!existsSync(path)) renameSync(aside, path);
        throw error;
      } finally { rmSync(staged, { recursive: true, force: true }); }
      // The verified transaction backup is retained for another recovery attempt.
      for (const { aside } of displaced) rmSync(aside, { recursive: true, force: true });
      routines.load();
      routines.data.routines = [...routines.data.routines.filter(row => row.pane !== `bot:${id}`), ...savedRoutines];
      routines.save();
      return { ok: true };
    }),
    moveObserved: ({ moved, directory }) => authorized(() => {
      const bot = original.read(id);
      const observed = Object.entries(bot?.helperEvents || {}).filter(([, event]) => event.state === 'observed');
      if (observed.length !== moved.length || observed.some(([key]) => !moved.some(item => item.key === key && typeof item.itemId === 'string'))) throw Error('Copied helper results do not match');
      for (const { key, itemId } of moved) {
        bot.helperEvents[key] = { ...bot.helperEvents[key], state: 'moved', moved: { reason: 'moved to the new chat', itemId, directory } };
      }
      original.write(bot);
      return { ok: true, settings: settings() };
    }),
    archiveOld: () => authorized(async () => {
      const state = inspect();
      if (!state.active || state.archived || state.busy || state.queued || state.helpers.length) throw Error('Old bot is not exclusively idle');
      const bot = bots.summary(id);
      const plan = botClosePlan({ bot, routines: routines.forPane(`bot:${id}`), watches: bots.watches(id), helperClosed });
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
      // Restore is a new incarnation. Settings may return, but pre-removal
      // callbacks must never regain their old generation's write authority.
      if (typeof bot.generationId !== 'string' || !bot.generationId) throw Error('Restored bot incarnation missing');
      const authority=current=>({version:1,values:Object.fromEntries(RESTORED_AUTHORITY_FIELDS.filter(key=>Object.hasOwn(current,key)).map(key=>[key,structuredClone(current[key])])),
        missing:RESTORED_AUTHORITY_FIELDS.filter(key=>!Object.hasOwn(current,key))});
      const restored = applyRestoredAuthority(saved.bot,authority(bot));
      if (bots.write(restored, { previousGeneration: bot.generationId }) !== true) throw Error('Restored bot settings were not admitted');
      const admitted=original.read(id);
      if(!admitted || admitted.generationId!==bot.generationId)throw Error('Restored bot readback identity changed');
      return { ok: true, restoredGeneration: admitted.generationId, restoredAuthority:authority(admitted) };
    }),
  };
}
