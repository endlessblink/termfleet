import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { mkdirSync, chmodSync, readFileSync, openSync, writeFileSync, fsyncSync, closeSync, renameSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const TRIAL_BOT_ID = '92e6640f5c55';
const modes = new Set(['off', 'preparing', 'archived', 'on', 'stopping', 'restoring', 'error']);
const initial = () => ({ version: 1, bot: TRIAL_BOT_ID, mode: 'off', generation: 'initial', changedAt: null, settings: null });
const exclusive = old => old?.verified === true && old.active === false && old.archived === true && old.refuses === true && old.busy === false && old.queued === 0 && Array.isArray(old.helpers) && old.helpers.length === 0;
const idle = old => old?.verified === true && old.active === true && old.archived === false && old.busy === false && old.queued === 0 && Array.isArray(old.helpers) && old.helpers.length === 0;
const validSettings = settings => settings && Array.isArray(settings.routines) && Array.isArray(settings.watches);

async function switchLock(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 }); chmodSync(directory, 0o700);
  const child = spawn('flock', ['-n', '-E', '73', join(directory, 'switch.lock'), process.execPath, '-e', 'process.stdout.write("locked\\n");process.stdin.resume();'], { stdio: ['pipe', 'pipe', 'pipe'] });
  child.stderr.resume();
  child.stdin.on('error', () => {});
  const acquired = await new Promise((resolveLock, reject) => {
    child.once('error', reject);
    child.stdout.once('data', () => resolveLock(true));
    child.once('exit', code => code === 73 ? resolveLock(false) : reject(Error('Trial switch lock failed')));
  });
  if (!acquired) throw Error('Trial switch already in progress');
  return async () => { if (child.exitCode !== null || child.signalCode !== null) return; const exited = once(child, 'exit'); child.stdin.end(); await exited; };
}

/** Trusted gateway library, with no import-time provisioning or service effects.
 * Old paths must consult blocksOld synchronously; only adapter operations bypass it.
 * Every adapter operation is scoped to TRIAL_BOT_ID and may not close terminals.
 */
export class TrialSwitch {
  constructor({ directory, adapter }) { this.directory = resolve(directory); this.adapter = adapter; }

  read() {
    let state;
    try { state = JSON.parse(readFileSync(join(this.directory, 'switch.json'), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return initial(); throw Error('Trial switch state unreadable; inspect retained state before recovery'); }
    if (state.version !== 1 || state.bot !== TRIAL_BOT_ID || !modes.has(state.mode) || typeof state.generation !== 'string' || (state.mode !== 'off' && !validSettings(state.settings))) throw Error('Trial switch state invalid; inspect retained state before recovery');
    return state;
  }

  save(state, mode) {
    const next = { ...state, mode, generation: randomUUID(), changedAt: new Date().toISOString() };
    const temporary = join(this.directory, `.switch-${next.generation}.tmp`);
    let fd;
    try {
      fd = openSync(temporary, 'wx', 0o600); writeFileSync(fd, JSON.stringify(next)); fsyncSync(fd); closeSync(fd); fd = undefined;
      renameSync(temporary, join(this.directory, 'switch.json'));
      const dir = openSync(this.directory, 'r'); try { fsyncSync(dir); } finally { closeSync(dir); }
    } finally { if (fd !== undefined) closeSync(fd); try { unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
    return next;
  }

  blocksOld() { try { return this.read().mode !== 'off'; } catch { return true; } }

  async allowMessages() {
    try {
      const state = this.read(); if (state.mode !== 'on') return false;
      if (!exclusive(await this.adapter.inspectOld()) || (await this.adapter.verifyNew())?.ok !== true) return false;
      const current = this.read();
      return current.mode === 'on' && current.generation === state.generation;
    } catch { return false; }
  }

  status(state = this.read()) {
    return { bot: TRIAL_BOT_ID, mode: state.mode, enabled: state.mode === 'on', changedAt: state.changedAt, source: 'record-core/1', requiresRecovery: !['off', 'on'].includes(state.mode) };
  }

  async readiness() {
    const status = await this.command('status');
    const reasons = [];
    if (status.mode === 'off') {
      const old = await this.adapter.inspectOld();
      if (old.verified !== true || !validSettings(old.settings)) reasons.push('The old chat and its unchanged history could not be confirmed.');
      if (old.active !== true || old.archived !== false) reasons.push('The old chat is not ready to hand over.');
      if (old.busy !== false) reasons.push(old.busy === true ? 'The old chat is still working. Wait for it to finish.' : 'The old chat could not be confirmed idle.');
      if (old.queued !== 0) reasons.push('The old chat still has waiting work, or it could not be checked. Settle it before starting.');
      if (!Array.isArray(old.helpers)) reasons.push('Open helpers could not be checked.');
      else if (old.helpers.length) {
        const names = old.helpers.map(helper => String(helper.name || helper.title || helper.paneId || 'Unnamed helper').slice(0, 120));
        reasons.push(`${names.length} ${names.length === 1 ? 'helper' : 'helpers'} still open: ${names.join(', ')}. Close them yourself before starting.`);
      }
    } else if (!status.enabled) reasons.push('The last change was not completed. Choose Back to the old chat to recover.');
    return { ...status, canStart: status.mode === 'off' && !reasons.length, reasons };
  }

  async check(name, ...args) {
    if ((await this.adapter[name](...args))?.ok !== true) throw Error(`Trial ${name} verification refused`);
  }

  async command(action) {
    if (action === 'status') {
      const state = this.read();
      return { ...this.status(state), enabled: state.mode === 'on' && await this.allowMessages() };
    }
    if (!['on', 'off'].includes(action)) throw Error('Choose on, off or status');
    const unlock = await switchLock(this.directory);
    let state;
    try {
      state = this.read();
      if (action === 'on') {
        if (state.mode === 'on') {
          if (!await this.allowMessages()) throw Error('Trial ownership no longer verified; switch off to recover');
          return this.status(state);
        }
        if (state.mode !== 'off') throw Error('Trial transfer incomplete; switch off to recover first');
        const old = await this.adapter.inspectOld();
        if (!idle(old) || !validSettings(old.settings)) throw Error('Trial transfer requires verified idle old ownership, empty queue and no owned helpers');
        // Persist the exact settings before any side effect. New and old ingress
        // are both disabled from this point until ownership is proved.
        state = this.save({ ...state, settings: structuredClone(old.settings) }, 'preparing');
        await this.check('verifyNew');
        if (!idle(await this.adapter.inspectOld())) throw Error('Old bot changed during transfer; exclusive ownership refused');
        await this.check('archiveOld');
        state = this.save(state, 'archived');
        if (!exclusive(await this.adapter.inspectOld())) throw Error('Old paths did not prove exclusive ownership');
        await this.check('verifyNew');
        state = this.save(state, 'on');
      } else {
        if (state.mode === 'off') return this.status(state);
        state = this.save(state, 'stopping');
        await this.check('stopNew');
        await this.check('reconcileNew');
        state = this.save(state, 'restoring');
        const old = await this.adapter.inspectOld();
        if (old.verified !== true || (old.active && old.archived)) throw Error('Old ownership cannot be verified for restore');
        if (!old.active) await this.check('restoreOld');
        await this.check('restoreSettings', structuredClone(state.settings));
        const restored = await this.adapter.inspectOld();
        if (!idle(restored) || !isDeepStrictEqual(restored.settings, state.settings)) throw Error('Exact old ownership/settings restoration not verified');
        state = this.save(state, 'off');
      }
      return this.status(state);
    } catch (error) {
      // Preflight failures do not disturb the old bot. Once a transfer begins,
      // every failure holds both paths closed until explicit off recovery.
      if (state && state.mode !== 'off') this.save(state, 'error');
      throw error;
    } finally { await unlock(); }
  }
}
