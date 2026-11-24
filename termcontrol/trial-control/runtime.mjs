import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync, renameSync, unlinkSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { call } from '../core/client.mjs';
import { ChatRunner } from '../runner/runner.mjs';
import { TRIAL_BOT_ID } from './switch.mjs';

const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms));
function birth(pid) { const stat = readFileSync(`/proc/${pid}/stat`, 'utf8'); return stat.slice(stat.lastIndexOf(')') + 2).split(/\s+/)[19]; }
function writerExited(owned) {
  if (!owned) return true;
  try { return birth(owned.writerPid) !== owned.writerStart || /State:\s+Z/.test(readFileSync(`/proc/${owned.writerPid}/status`, 'utf8')); }
  catch (error) { return error.code === 'ENOENT' || error.code === 'ESRCH'; }
}
async function settled(promise, ms = 2000) {
  let timer;
  try { return await Promise.race([Promise.resolve(promise).then(() => true, () => false), new Promise(done => { timer = setTimeout(() => done(false), ms); })]); }
  finally { clearTimeout(timer); }
}
const executable = entry => entry.kind === 'owner-message' || entry.kind === 'agent-hand-off' || entry.payload.wakeFor || entry.payload.reason === 'Requested history lookup';

// Constructing this supervisor starts nothing. Only an explicit switch starts it.
export class TrialRuntime {
  constructor(directory, botId = TRIAL_BOT_ID) { this.botId = botId; this.directory = resolve(directory); this.child = null; this.runner = null; this.wanted = false; this.ready = null; }
  marker() { return join(this.directory, 'runtime-worker.json'); }
  config() {
    const options = JSON.parse(readFileSync(join(this.directory, 'runtime.json'), 'utf8'));
    const { sources } = JSON.parse(readFileSync(join(this.directory, 'config.json'), 'utf8'));
    if (options.version !== 1 || options.bot !== this.botId || !sources?.length || sources.filter(s => s.role === 'owner').length !== 1 || sources.filter(s => s.role === 'bot').length !== 1 || !sources.some(s => s.role === 'agent') || sources.some(s => s.conversation !== sources[0].conversation) || !existsSync(options.cwd)) throw Error('Trial is not provisioned');
    if (options.historySnapshot) {
      const manifest = JSON.parse(readFileSync(join(this.directory, 'manifest.json'), 'utf8'));
      const owner = sources.find(source => source.role === 'owner');
      if (!/^[0-9a-f]{64}$/.test(options.historySnapshot) || manifest.botId !== this.botId || manifest.snapshot !== options.historySnapshot || !manifest.owner || ['id', 'conversation', 'run', 'token'].some(key => manifest.owner[key] !== owner[key])) throw Error('Imported history identity mismatch');
    }
    return { ...options, directory: this.directory, sources: sources.filter(source => source.role !== 'importer') };
  }
  spawnCore() {
    if (this.child || !this.wanted) return;
    const child = spawn(process.execPath, [new URL('../core/service.mjs', import.meta.url).pathname, this.directory], {
      stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=192' },
    });
    this.child = child; this.ready = null;
    child.stderr.resume(); // No capability/config/provider output in gateway logs.
    const lines = createInterface({ input: child.stdout });
    lines.on('line', line => {
      // Never accept a borrowed socket: readiness comes from OUR service pipe.
      try {
        const event = JSON.parse(line);
        if (event.event === 'ready' && event.protocol === 1 && Number.isSafeInteger(event.pid) && this.child === child && readFileSync(`/proc/${event.pid}/status`, 'utf8').includes(`PPid:\t${child.pid}\n`)) this.ready = { child, writerPid: event.pid, writerStart: birth(event.pid) };
      } catch { /* Malformed readiness never opens admission. */ }
    });
    child.once('error', () => { if (this.child === child) { this.wanted = false; this.child = null; this.ready = null; } });
    child.once('exit', code => {
      lines.close();
      if (this.child === child) { this.child = null; this.ready = null; }
      if (code === 73) { this.wanted = false; return; } // Never borrow another writer.
      if (this.wanted) { this.restart = setTimeout(() => this.spawnCore(), 500); this.restart.unref(); }
    });
  }
  async verifyHistory(options) {
    if (!options.historySnapshot) return;
    const receiptPath = join(this.directory, 'history-verified.json');
    if (existsSync(receiptPath)) {
      const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
      if (receipt.version !== 1 || receipt.bot !== this.botId || receipt.snapshot !== options.historySnapshot) throw Error('Imported history receipt mismatch');
      return;
    }
    const manifest = JSON.parse(readFileSync(join(this.directory, 'manifest.json'), 'utf8'));
    const { verify } = await import('../core/import/index.mjs');
    const counts = await verify(this.directory, manifest);
    const temporary = `${receiptPath}.pending`;
    writeFileSync(temporary, JSON.stringify({ version: 1, bot: this.botId, snapshot: options.historySnapshot, verifiedAt: new Date().toISOString(), counts }), { mode: 0o600 });
    renameSync(temporary, receiptPath);
  }
  async start() {
    if (this.starting) return this.starting;
    this.starting = (async () => {
      const options = this.config();
      if (!this.runner && existsSync(this.marker())) throw Error('Previous worker requires owned-child reconciliation before restart');
      if (this.runner && this.switchedOff) throw Error('Previous trial worker must finish reconciliation before restart');
      if (this.runner && !this.opened) throw Error('Trial runner initialization incomplete; switch off to recover');
      this.wanted = true; this.spawnCore();
      for (let attempt = 0; attempt < 500; attempt++) {
        if (!this.wanted) throw Error('Private core ownership refused');
        if (!this.ready || this.ready.child !== this.child) { await delay(20); continue; }
        const owned = this.ready;
        try {
          const response = await call(this.directory, options.sources.find(source => source.role === 'owner').token, 'GET', '/view?limit=1');
          if (this.ready !== owned) continue;
          if (response.status === 200) {
            if (!this.runner) {
              try { await this.verifyHistory(options); } catch (error) { throw Object.assign(error, { fatal: true }); }
              if (this.ready !== owned) continue;
              writeFileSync(this.marker(), JSON.stringify({ version: 1, gatewayPid: process.pid, writerPid: owned.writerPid, state: 'owned-child-reconciliation-required-after-unclean-exit' }), { mode: 0o600, flag: 'wx' });
              this.switchedOff = false;
              this.runner = new ChatRunner(options);
              await this.runner.open();
              this.opened = true;
            }
            return { ok: true };
          }
        } catch (error) { if (error.fatal || this.runner) throw error; }
        await delay(20);
      }
      throw Error('Private core did not become available');
    })().finally(() => { this.starting = null; });
    return this.starting;
  }
  // A chat its owner stopped is still the verified record: only he can continue it (D38). Being switched off is different.
  async verify() {
    if (!this.runner || !this.opened || this.switchedOff || !this.child || !this.ready || this.child.exitCode !== null || !this.wanted) return { ok: false };
    const ready = this.ready;
    const response = await call(this.directory, this.runner.owner.token, 'GET', '/view?limit=1');
    return { ok: this.ready === ready && response.status === 200 && response.body.conversation === this.runner.owner.conversation };
  }
  async stop() {
    if (!this.runner) return { ok: !existsSync(this.marker()) };
    this.switchedOff = true;
    await this.runner.stopProcesses();
    if (!await settled(this.runner.draining)) return { ok: false };
    // Undo holds accepted work for review; the owner's separate Stop stays permanent.
    this.reconciling ??= (async () => {
      await this.runner.recoverInterrupted({ previousWorkerExited: true });
      const view = await this.runner.view();
      for (const entry of view.entries.filter(entry => entry.state === 'waiting' && executable(entry))) await this.runner.state(this.runner.bot, entry, 'failed', 'Held for review after trial transfer; not replayed');
      this.reconciled = true;
    })().finally(() => { this.reconciling = null; });
    // Missing core never stalls gateway shutdown or releases old ownership. The
    // retained reconciliation may settle later; a retry still needs its proof.
    return { ok: await settled(this.reconciling, 5000) && this.runner.processes.size === 0 };
  }
  async close() {
    this.wanted = false; clearTimeout(this.restart); if (this.runner) this.switchedOff = true;
    let drained = true;
    if (this.runner) { await this.runner.stopProcesses(); drained = await settled(this.runner.draining); }
    if (this.reconciling) drained = await settled(this.reconciling) && drained;
    const child = this.child;
    const owned = this.ready;
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'); child.kill('SIGTERM');
      if (!await settled(exited)) {
        // Killing just the service wrapper could leave its locked writer alive.
        // Escalate only the exact child whose birth identity we observed ready.
        try { if (owned?.child === child && birth(owned.writerPid) === owned.writerStart) process.kill(owned.writerPid, 'SIGKILL'); } catch { /* Already exited. */ }
        child.kill('SIGKILL'); await settled(exited);
      }
    }
    for (let attempt = 0; owned && !writerExited(owned) && attempt < 100; attempt++) await delay(20);
    const clean = drained && !this.child && writerExited(owned) && (!this.runner || this.runner.processes.size === 0);
    if (clean && this.reconciled) { unlinkSync(this.marker()); this.runner = null; this.opened = false; this.reconciled = false; }
    return { ok: clean && !existsSync(this.marker()) };
  }
}
