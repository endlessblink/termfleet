// One agent's conversation record: the verified record core (termcontrol/core) run as its own locked writer process.
// agentd never opens the database itself. It speaks to the writer over its private socket, and when the writer is
// down it leaves the entry in the writer's outage inbox, which is replayed in order when the writer is back.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { call } from '../termcontrol/core/client.mjs';
import { report } from '../termcontrol/core/report.mjs';

const CORE = new URL('../termcontrol/core/service.mjs', import.meta.url).pathname;

async function writeJson(path, value) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(value, null, 1), { mode: 0o600 });
  await rename(temporary, path);
}

/** Identities are made once per agent and never rebound (the core refuses a changed identity). */
async function identity(directory, agentId) {
  const file = join(directory, 'identity.json');
  if (existsSync(file)) return JSON.parse(await readFile(file, 'utf8'));
  const conversation = randomUUID();
  const made = {
    owner: { id: randomUUID(), conversation, run: randomUUID(), sender: 'noam', role: 'owner', token: randomUUID() + randomUUID() },
    bot: { id: randomUUID(), conversation, run: randomUUID(), sender: agentId, role: 'bot', token: randomUUID() + randomUUID() },
  };
  await writeJson(file, made);
  return made;
}

export class Record {
  constructor({ directory, agentId, coreBin = process.execPath, log = () => {} }) {
    Object.assign(this, { directory, agentId, coreBin, log });
    this.dataDir = join(directory, 'record');
    this.sequences = { owner: 0, bot: 0 };
    this.queue = Promise.resolve();
    this.child = null;
    this.ready = false;
    this.stopping = false;
  }

  async open() {
    await mkdir(this.dataDir, { recursive: true, mode: 0o700 });
    this.ids = await identity(this.directory, this.agentId);
    await writeJson(join(this.dataDir, 'config.json'), { sources: [this.ids.owner, this.ids.bot], reserveBytes: 16 * 1024 * 1024 });
    const saved = join(this.directory, 'sequences.json');
    if (existsSync(saved)) this.sequences = { ...this.sequences, ...JSON.parse(await readFile(saved, 'utf8')) };
    this.start();
    await this.waitReady(10_000);
  }

  start() {
    if (this.stopping) return;
    this.ready = false;
    const child = spawn(this.coreBin, [CORE, this.dataDir], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_NO_WARNINGS: '1' } });
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      for (const line of chunk.split('\n')) {
        if (!line.trim()) continue;
        try { const event = JSON.parse(line); if (event.event === 'ready') this.ready = true; else if (event.event !== 'entry-committed') this.log('record', event); } catch { /* not ours */ }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', text => this.log('record-stderr', { text: text.slice(0, 500) }));
    child.on('exit', (code, signal) => {
      if (this.child !== child) return;
      this.ready = false;
      if (this.stopping) return;
      // The writer is restarted; entries made meanwhile wait in its outage inbox.
      this.log('record-restart', { code, signal });
      setTimeout(() => this.start(), 1000).unref();
    });
  }

  async waitReady(ms) {
    const until = Date.now() + ms;
    while (!this.ready) {
      if (Date.now() > until) throw new Error('The conversation record did not start in time.');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }

  /** Stops the writer and resolves once it has exited (at most 3 s). */
  close() {
    this.stopping = true;
    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    return new Promise(resolve => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 3000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
      child.kill('SIGTERM');
    });
  }

  /**
   * Adds one entry as `who` ('owner' | 'bot'). Calls are serialized so each source's sequence stays contiguous.
   * Returns { status: 'accepted' | 'rejected' | 'pending' | 'saved', id, error? }.
   */
  add(who, action, { payload, relatesTo = null, expected = null, recipient = null } = {}) {
    const run = async () => {
      // After close another service may own these numbers; writing now would reuse one.
      if (this.stopping) return { status: 'rejected', id: null, error: 'closed' };
      const source = this.ids[who];
      const sequence = this.sequences[who] + 1;
      const envelope = { protocol: 1, id: randomUUID(), source: source.id, token: source.token, conversation: source.conversation,
        run: source.run, sequence, created: new Date().toISOString(), action, recipient, relatesTo, expected, payload };
      // The number is kept before the entry is sent, so a crash never reuses it for different words.
      this.sequences[who] = sequence;
      await writeJson(join(this.directory, 'sequences.json'), this.sequences);
      try {
        const response = await call(this.dataDir, source.token, 'POST', '/entries', envelope);
        if (response.status >= 400 && response.status !== 409) throw Object.assign(new Error(response.body?.error || `record refused (${response.status})`), { permanent: true });
        return { status: response.body.status, id: envelope.id, error: response.body.error ?? null };
      } catch (error) {
        if (error.permanent) throw error;
        // The writer is not answering: keep the entry durably in its outage inbox.
        await report(join(this.dataDir, 'inbox'), envelope, { budgetMs: 3000 });
        return { status: 'saved', id: envelope.id };
      }
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => {});
    return result;
  }

  async view({ limit = 200, before } = {}) {
    const query = new URLSearchParams({ limit: String(limit) });
    if (before) query.set('before', String(before));
    const response = await call(this.dataDir, this.ids.owner.token, 'GET', `/view?${query}`);
    if (response.status !== 200) throw new Error(response.body?.error || 'record view failed');
    return response.body;
  }

  /** The fresh state of one entry, for actions that must name what they expect. */
  async entry(id) {
    const view = await this.view({ limit: 500 });
    return view.projection.openItems.find(e => e.id === id) ?? view.entries.find(e => e.id === id) ?? null;
  }
}
