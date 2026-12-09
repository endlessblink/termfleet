// One agent: its record, its engine and its one status. Everything Noam sees comes from here.
// Rules kept from the old loop's table (docs/audits/2026-12-07-engine-replacement-plan.md):
//   T1  messages that arrive while busy go into ONE next turn, oldest first, numbered
//   T7  a turn cut off by the engine stopping runs again once, told to check what already happened
//   T15 the chat shows life at once, then the engine's own activity lines, one per change
//   T18 a failure is one plain Hebrew line with Retry, never raw text in the chat
//   T19 queued work never waits for a new event
// Status is never guessed: "working" only while an engine turn is in flight, "stalled" when it has been silent too long.
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve, isAbsolute, basename } from 'node:path';
import { execFile } from 'node:child_process';
import { Record } from './record.mjs';
import { Helpers } from './helpers.mjs';

import { modelChoices } from './models.mjs';
import { ClaudeEngine } from './engines/claude.mjs';
import { CodexEngine } from './engines/codex.mjs';

const ENGINES = { claude: ClaudeEngine, codex: CodexEngine };
const ENGINE_NAMES = { claude: 'Claude', codex: 'Codex' };

export class Agent extends EventEmitter {
  /**
   * config: { id, name, engine: 'claude'|'codex', cwd, rules, model?, extraDirs?, allowedTools?, permissionMode? }
   * stateDir: this agent's private folder; tools: how engines start the tool server (filled per agent by the service).
   */
  constructor({ config, stateDir, tools, log = () => {}, stallMs = Number(process.env.AGENTD_STALL_MS || 10 * 60_000), progressEveryMs = 15_000, engineFactory = null }) {
    super();
    Object.assign(this, { config, stateDir, tools, log, stallMs, progressEveryMs, engineFactory });
    this.id = config.id;
    this.record = new Record({ directory: stateDir, agentId: config.id, log: (event, data) => log(event, { agent: config.id, ...data }) });
    this.queue = [];          // owner entries not yet given to the engine: { id, text, kind: 'message'|'answer' }
    this.inFlight = null;     // { entries, files, attempt, startedAt }
    this.status = { kind: 'idle', line: '', since: Date.now(), lastEventAt: null, limit: null };
    this.lastProgressAt = 0;
    this.engine = null;
    this.helpers = new Helpers({ stateDir, cwd: config.cwd, log: (event, data) => log(event, { agent: config.id, ...data }) });
  }

  async open() {
    const Engine = ENGINES[this.config.engine];
    if (!Engine && !this.engineFactory) throw new Error(`unknown engine ${this.config.engine}`);
    await mkdir(this.stateDir, { recursive: true, mode: 0o700 });
    await this.record.open();
    await this.helpers.load();
    const sessionFile = join(this.stateDir, 'session.json');
    const saved = existsSync(sessionFile) ? JSON.parse(await readFile(sessionFile, 'utf8')) : {};
    const sessionId = saved.engine === this.config.engine ? saved.id : null;
    const settingsFile = join(this.stateDir, 'settings.json');
    if (existsSync(settingsFile)) { try { const s = JSON.parse(await readFile(settingsFile, 'utf8')); if (s.model) this.config = { ...this.config, model: s.model }; } catch { /* keep the configured model */ } }
    const agent = { ...this.config, rules: chatRules(this.config.rules) };
    this.engine = this.engineFactory ? this.engineFactory({ agent, tools: this.tools, sessionId })
      : new Engine({ agent, tools: this.tools, sessionId, log: (event, data) => this.log(event, { agent: this.id, ...data }) });
    this.engine.on('event', event => this.onEngineEvent(event));
    await this.recover();
    this.watchdog = setInterval(() => this.checkStall(), Math.min(30_000, Math.max(50, Math.floor(this.stallMs / 3))));
    this.watchdog.unref();
  }

  close() {
    this.closed = true;
    clearInterval(this.watchdog);
    this.engine?.stop();
    return this.record.close();
  }

  /** After a restart: owner messages still open in the record are queued again, so nothing he said is lost. */
  async recover() {
    const view = await this.record.view({ limit: 50 });
    const open = view.projection.openItems.filter(e => e.kind === 'owner-message' && ['waiting', 'delivered', 'received', 'working'].includes(e.state));
    for (const e of open) this.queue.push({ id: e.id, text: e.payload.text, kind: 'message', resumed: e.state === 'working' || e.state === 'received' });
    if (view.projection.openItems.some(e => e.kind === 'question' && e.state === 'waiting-for-answer')) this.setStatus('needs-you', 'מחכה לתשובה שלך');
    if (this.queue.length) setImmediate(() => this.drain());
  }

  setStatus(kind, line = '', extra = {}) {
    const changed = kind !== this.status.kind || line !== this.status.line;
    this.status = { ...this.status, kind, line, ...(changed ? { since: Date.now() } : {}), ...extra };
    if (changed) this.emit('changed', { agent: this.id, status: this.status });
  }

  async saveSession(id) {
    await writeFile(join(this.stateDir, 'session.json'), JSON.stringify({ engine: this.config.engine, id }), { mode: 0o600 });
  }

  onEngineEvent(event) {
    this.status.lastEventAt = Date.now();
    if (event.type === 'session') this.saveSession(event.id).catch(error => this.log('session-save-failed', { agent: this.id, error: error.message }));
    else if (event.type === 'limit') { this.status.limit = event.info; this.emit('changed', { agent: this.id, status: this.status }); }
    else if (event.type === 'activity' && this.inFlight) this.progress(event.text);
  }

  progress(text) {
    if (this.status.kind === 'stalled') this.log('stall-ended', { agent: this.id });
    // The steps shown beside the chat are only what really happened in this turn, newest last.
    const steps = this.inFlight?.steps;
    if (steps && text && steps.at(-1) !== text) { steps.push(text); if (steps.length > 6) steps.shift(); }
    this.setStatus('working', text);
    const now = Date.now();
    // The record keeps the steps, at most one every few seconds; the live line always shows the newest.
    if (now - this.lastProgressAt < this.progressEveryMs) return;
    this.lastProgressAt = now;
    const target = this.inFlight?.entries.find(e => e.kind === 'message');
    if (target) {
      this.record.entry(target.id).then(fresh => fresh && this.record.add('bot', 'progress', { relatesTo: target.id,
        expected: { state: fresh.state, revision: fresh.state_revision }, payload: { text } })).catch(() => {});
    }
  }

  checkStall() {
    if (!this.inFlight || this.status.kind === 'stalled') return;
    const last = this.status.lastEventAt || this.inFlight.startedAt;
    if (Date.now() - last > this.stallMs) {
      const minutes = Math.round((Date.now() - last) / 60_000);
      this.setStatus('stalled', `אין סימן חיים מ-${ENGINE_NAMES[this.config.engine] || 'המנוע'} כבר ${minutes} דקות`);
      // A stuck bot needs Noam (stop or try again), so it wakes the phone once, like a question does.
      this.phone('stalled', `אין סימן חיים כבר ${minutes} דקות. אפשר לעצור ולנסות שוב.`);
    }
  }

  // ---- what Noam does -------------------------------------------------------------------------------------------

  async ownerMessage(text) {
    const clean = String(text || '').trim();
    if (!clean) throw new Error('empty message');
    const added = await this.record.add('owner', 'message', { recipient: this.id, payload: { text: clean, assignedRun: this.record.ids.bot.run } });
    if (added.status === 'rejected') throw new Error(added.error || 'the record refused the message');
    this.queue.push({ id: added.id, text: clean, kind: 'message' });
    // Life at once (T15): he sees it was taken, before the engine has said anything.
    if (!this.inFlight) this.setStatus('working', 'קיבלתי, מתחיל');
    else this.emit('changed', { agent: this.id, status: this.status });
    setImmediate(() => this.drain());
    return { id: added.id, queued: Boolean(this.inFlight) };
  }

  async answer(questionId, text) {
    const question = await this.record.entry(questionId);
    if (!question || question.kind !== 'question') throw new Error('no such question');
    if (question.state !== 'waiting-for-answer') throw new Error('this question was already answered');
    const added = await this.record.add('owner', 'answer', { relatesTo: questionId, expected: { state: question.state, revision: question.state_revision }, payload: { text } });
    if (added.status === 'rejected') throw new Error(added.error || 'the record refused the answer');
    this.queue.push({ id: added.id, text: `תשובה של נועם לשאלה "${question.payload.text}": ${text}`, kind: 'answer' });
    this.setStatus('working',this.inFlight ? this.status.line : 'קיבלתי את התשובה, ממשיך');
    setImmediate(() => this.drain());
    return { id: added.id };
  }

  /** Stops the turn in flight. His messages in it are closed as stopped, never silently dropped. */
  async stop() {
    if (!this.inFlight) return { stopped: false };
    this.inFlight.stopped = true;
    this.engine.interrupt();
    return { stopped: true };
  }

  async retry(entryId) {
    const entry = await this.record.entry(entryId);
    if (!entry || entry.kind !== 'owner-message') throw new Error('no such message');
    if (entry.state !== 'failed') throw new Error('this message did not fail');
    const added = await this.record.add('owner', 'message', { recipient: this.id, payload: { text: entry.payload.text, assignedRun: this.record.ids.bot.run, retryOf: entryId } });
    this.queue.push({ id: added.id, text: entry.payload.text, kind: 'message' });
    setImmediate(() => this.drain());
    return { id: added.id };
  }

  // ---- what the engine does through its tools -------------------------------------------------------------------

  async tool(name, input) {
    if (name === 'ask_owner') {
      const options = Array.isArray(input.options) ? input.options.map(String).filter(Boolean).slice(0, 4) : [];
      const added = await this.record.add('bot', 'question', { payload: { text: String(input.question || '').trim(), options } });
      if (added.status === 'rejected') return { ok: false, message: added.error };
      this.setStatus('needs-you', 'מחכה לתשובה שלך');
      this.pendingQuestion = true;
      this.phone('waits', String(input.question || ''));
      return { ok: true, message: 'The question is shown to Noam as a card. End your turn now; his answer arrives as his next message.' };
    }
    if (name === 'show_progress') {
      if (!this.inFlight) return { ok: false, message: 'No turn is running.' };
      this.progress(String(input.text || '').slice(0, 120));
      return { ok: true, message: 'Shown.' };
    }
    if (name === 'send_file') {
      const path = String(input.path || '');
      if (!isAbsolute(path)) return { ok: false, message: 'Give an absolute path.' };
      const roots = [this.config.cwd, ...(this.config.extraDirs || [])].map(p => resolve(p));
      if (!roots.some(root => resolve(path) === root || resolve(path).startsWith(root + '/'))) return { ok: false, message: 'That file is outside your working folders.' };
      if (!this.inFlight) return { ok: false, message: 'No turn is running.' };
      // The file may sit on a slow or stuck drive (drive D froze the old service on 7 Dec). It is copied into the
      // service's own folder by a separate process with a time limit, so no disk call here can freeze the bots.
      const copied = await this.copyShown(resolve(path));
      if (!copied.ok) return { ok: false, message: copied.message };
      this.inFlight.files.push({ path: copied.path, from: resolve(path), caption: input.caption ? String(input.caption) : '' });
      return { ok: true, message: 'The file will be shown with your answer.' };
    }
    if (name === 'start_helper') {
      if (!this.inFlight) return { ok: false, message: 'No turn is running.' };
      this.progress(`מעביר לעוזר בטרמינל: ${String(input.title || '').slice(0, 60)}`);
      const started = await this.helpers.start(input);
      if (started.ok) this.emit('changed', { agent: this.id, status: this.status });
      return { ok: started.ok, message: started.message };
    }
    if (name === 'helper_status') return this.helpers.status(input);
    return { ok: false, message: `unknown tool ${name}` };
  }

  // ---- the turn loop -------------------------------------------------------------------------------------------

  async drain() {
    if (this.closed || this.inFlight || !this.queue.length || this.draining) return;
    this.draining = true;
    try {
      const entries = this.queue.splice(0);
      this.inFlight = { entries, files: [], steps: [], attempt: 1, startedAt: Date.now() };
      this.pendingQuestion = false;
      this.lastProgressAt = 0;
      for (const e of entries.filter(e => e.kind === 'message')) await this.mark(e.id, 'working', 'The agent is working on it');
      this.setStatus('working', this.status.kind === 'working' && this.status.line ? this.status.line : 'מתחיל לעבוד', { lastEventAt: Date.now() });
      const resumed = entries.some(e => e.resumed);
      await this.runTurn(this.prompt(entries, resumed));
    } catch (error) {
      // The record stopped answering mid-turn. Never crash the service; the open entries are picked up again on restart.
      this.log('turn-error', { agent: this.id, error: error.message });
      if (!this.closed) { this.inFlight = null; this.setStatus('failed', 'רשומת השיחה לא ענתה. ההודעה תטופל שוב אחרי הפעלה מחדש'); }
    } finally {
      this.draining = false;
    }
  }

  prompt(entries, resumed) {
    const body = entries.length === 1 ? entries[0].text : entries.map((e, i) => `(${i + 1}) ${e.text}`).join('\n\n');
    const note = resumed ? 'The previous run of this request was cut off. First check what was already done, then continue without repeating it.\n\n' : '';
    return `${note}${body}`;
  }

  async runTurn(text) {
    const result = await this.engine.turn(text);
    // Closed meanwhile: leave the entries open so the next start picks them up again.
    if (this.closed) return;
    const flight = this.inFlight;
    if (result.sessionId) this.saveSession(result.sessionId).catch(() => {});
    if (flight.stopped) return this.settle(flight, 'dismissed', 'נעצר לפי בקשתך');
    if (!result.ok && flight.attempt === 1 && result.error !== 'busy' && !this.pendingQuestion) {
      // T7: once, with a note to check what already happened.
      flight.attempt = 2;
      this.log('turn-retry', { agent: this.id, error: result.error });
      this.setStatus('working', 'המנוע נעצר באמצע, ממשיך מאיפה שהפסיק', { lastEventAt: Date.now() });
      return this.runTurn(`The previous run was cut off (${String(result.error).slice(0, 200)}). Check what was already done, then finish the request:\n\n${text}`);
    }
    if (!result.ok) {
      this.log('turn-failed', { agent: this.id, error: result.error });
      await this.notice(`לא הצלחתי לסיים: ${plainError(result.error)}. אפשר ללחוץ "נסה שוב".`);
      this.phone('waits', `לא הצליח לסיים: ${plainError(result.error)}. אפשר ללחוץ "נסה שוב".`);
      return this.settle(flight, 'failed', plainError(result.error));
    }
    const answer = String(result.text || '').trim();
    if (answer || flight.files.length) {
      await this.record.add('bot', 'message', { payload: { text: answer, files: flight.files,
        line: JSON.stringify({ id: `a-${Date.now()}`, role: 'assistant' }), order: Date.now() } });
      if (!this.pendingQuestion) this.phone('finished', answer.split('\n').find(l => l.trim()) || (flight.files.length ? 'יש קובץ חדש בצ\'אט' : ''));
    }
    return this.settle(flight, 'closed', 'Answered');
  }

  async settle(flight, state, reason) {
    for (const e of flight.entries.filter(e => e.kind === 'message')) {
      if (state === 'dismissed') {
        const fresh = await this.record.entry(e.id);
        if (fresh && !['closed', 'dismissed', 'failed'].includes(fresh.state)) await this.record.add('owner', 'dismiss', { relatesTo: e.id, expected: { state: fresh.state, revision: fresh.state_revision }, payload: { reason } });
      } else await this.mark(e.id, state, reason);
    }
    this.inFlight = null;
    // Still inside drain() here, so the next turn starts once this one has fully unwound (T19).
    if (this.queue.length) { setImmediate(() => this.drain()); return; }
    if (this.pendingQuestion) this.setStatus('needs-you', 'מחכה לתשובה שלך');
    else if (state === 'failed') this.setStatus('failed', reason);
    else this.setStatus('idle', state === 'dismissed' ? 'נעצר' : '');
  }

  async mark(id, state, reason) {
    const fresh = await this.record.entry(id);
    if (!fresh || fresh.state === state || ['closed', 'dismissed', 'failed', 'finished-claimed', 'held-after-stop'].includes(fresh.state)) return;
    const added = await this.record.add('bot', 'state', { relatesTo: id, expected: { state: fresh.state, revision: fresh.state_revision }, payload: { state, reason } });
    if (added.status === 'rejected') this.log('state-refused', { agent: this.id, id, state, error: added.error });
  }

  async notice(text) {
    await this.record.add('bot', 'guard', { payload: { notice: true, text } });
  }

  // ---- what the screens read ------------------------------------------------------------------------------------

  async chat({ limit = 200 } = {}) {
    const view = await this.record.view({ limit });
    const items = [];
    const byId = new Map();
    for (const e of view.entries) {
      const p = e.payload || {};
      let item = null;
      if (e.kind === 'owner-message') item = { id: e.id, role: 'me', text: p.text, at: e.created, state: e.state, reason: e.reason };
      else if (e.kind === 'bot-answer') item = { id: e.id, role: 'agent', text: p.text, files: (p.files || []).map(f => ({ name: f.path.split('/').pop(), caption: f.caption, path: f.path })), at: e.created };
      else if (e.kind === 'question') item = { id: e.id, role: 'question', text: p.text, options: p.options || [], at: e.created, open: e.state === 'waiting-for-answer' };
      else if (e.kind === 'answer-to-question') { const q = byId.get(e.relates_to); if (q) q.answer = p.text; }
      else if (e.kind === 'guard-notice' && p.notice) item = { id: e.id, role: 'notice', text: p.text, at: e.created };
      if (item) { items.push(item); byId.set(item.id, item); }
    }
    return { agent: this.summary(), items, nextBefore: view.nextBefore, viewVersion: view.viewVersion };
  }

  /** A phone notice (design E): only when the bot waits for Noam, got stuck, or finished. The service decides whether to send. */
  phone(kind, body) {
    const name = this.config.displayName || this.config.name || this.id;
    this.emit('phone', { agent: this.id, kind, title: kind === 'waits' ? `${name} מחכה לך` : kind === 'stalled' ? `${name} נתקע` : `${name} סיים`, body: String(body).replace(/[*`]/g, '').slice(0, 200), url: `/#${encodeURIComponent(this.id)}` });
  }

  /** Copies a shown file by a child process with a time limit; a stuck drive is reported, never waited on. */
  async copyShown(path) {
    const dir = join(this.stateDir, 'files');
    await mkdir(dir, { recursive: true });
    const dest = join(dir, `${Date.now()}-${basename(path)}`);
    const limit = Number(process.env.AGENTD_FILE_COPY_MS || 20_000);
    return new Promise(done => {
      execFile(process.env.AGENTD_COPY_BIN || 'cp', ['--', path, dest], { timeout: limit, killSignal: 'SIGKILL' }, (error, _out, stderr) => {
        if (!error) return done({ ok: true, path: dest });
        this.log('file-copy-failed', { agent: this.id, path, timedOut: Boolean(error.killed), error: String(stderr || error.message).slice(0, 200) });
        if (error.killed) return done({ ok: false, message: `The drive holding that file did not answer within ${Math.round(limit / 1000)} s. Tell Noam the file could not be shown because the drive is not responding.` });
        return done({ ok: false, message: /No such file/i.test(String(stderr)) ? 'No file at that path.' : 'The file could not be read.' });
      });
    });
  }

  /** Noam picks the model in the chat; it applies from the next turn and survives restarts. */
  async setModel(model) {
    const value = String(model || '').trim();
    if (value && !modelChoices(this.config.engine).some(m => m.id === value)) return { ok: false, message: `unknown model ${value}` };
    this.config = { ...this.config, model: value || undefined };
    await writeFile(join(this.stateDir, 'settings.json'), JSON.stringify({ model: value || null }), { mode: 0o600 });
    this.engine.setModel?.(value || undefined);
    this.emit('changed', { agent: this.id, status: this.status });
    return { ok: true, model: value || null, applies: this.inFlight ? 'next-turn' : 'now' };
  }

  summary() {
    return { id: this.id, name: this.config.name || this.id, engine: this.config.engine, engineName: ENGINE_NAMES[this.config.engine] || this.config.engine,
      model: this.config.model || null, models: modelChoices(this.config.engine), status: this.status, queued: this.queue.length, working: Boolean(this.inFlight),
      startedAt: this.inFlight?.startedAt ?? null, steps: this.inFlight ? [...this.inFlight.steps] : [], helpers: this.helpers.recent() };
  }
}

/**
 * How every agent talks on the chat screen, before the bot's own rules. Without it, the engine's general
 * habits for coding sessions (English status footers and the like) reach Noam's chat.
 */
export function chatRules(own) {
  const base = [
    'You are talking with Noam in a chat screen on his phone and desktop, not in a terminal.',
    'Write every reply to him in plain, short Hebrew. No English status lines, no "Next I\'m doing" footers, no file paths unless he asks.',
    'To ask him to choose or decide, call the ask_owner tool with the options; his answer comes back as your next message.',
    'To show him a picture or file, call send_file. For long work, call show_progress with one plain line at each real step.',
    'To hand creation work to a terminal agent, call start_helper (never start terminals yourself with shell commands), then check it with helper_status and look at the result before you report.',
  ].join('\n');
  return own ? `${base}\n\n${own}` : base;
}

/** One short Hebrew reason for a failure; the raw text stays in the log. */
export function plainError(error) {
  const text = String(error || '');
  if (/rate.?limit|usage limit|quota|429/i.test(text)) return 'הגעתי למכסת השימוש של המנוי';
  if (/not logged in|login|auth|401|403/i.test(text)) return 'המנוע לא מחובר לחשבון. צריך להתחבר מחדש';
  if (/ENOENT|not found/i.test(text)) return 'המנוע לא נמצא במחשב';
  if (/stopped|SIGTERM|SIGKILL|exit/i.test(text)) return 'המנוע נעצר באמצע';
  if (/timed? ?out|in time/i.test(text)) return 'המנוע לא ענה בזמן';
  return 'המנוע החזיר שגיאה';
}
