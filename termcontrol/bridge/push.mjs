import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { withFileMutationLock } from '../../scripts/lib/helper-history.mjs';
import { readPushStore, validatePushMutation, validEndpoint, preparePush, enqueuePush, pushReceipt, dispatchPush } from './push-delivery.mjs';
import { pickupSubscription, pendingPush, claimPush, receiptPush } from './push-pickup.mjs';
import { phoneWords } from './phone-words.mjs';

/**
 * Phone notifications for bots (TF-096 part 7; Noam chose "App notification":
 * a normal phone notification from the agents app, on/off per bot).
 *
 * Standard Web Push without a payload: the push only wakes the phone's service
 * worker, which then picks up its exact saved notices from the signed-in bridge.
 * So no message text passes through the push service, and no payload encryption
 * is needed. The bridge signs each push with its own VAPID key (ES256).
 */

const defaultDir = () => process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export class Push {
  constructor({ dir = defaultDir(), now = () => Date.now(), fetchImpl = (...a) => fetch(...a), automatic = null, policy = () => ({}) } = {}) {
    this.file = path.join(dir, 'push.json');
    this.now = now;
    this.fetch = fetchImpl;
    this.lastSeenVisible = 0;
    this.automatic = automatic;
    this.policy = policy;
    this.reconciled = false;
  }

  reconcileInterrupted() {
    if (this.reconciled) return;
    if (this.read().queue.some(entry => entry.version === 1 && entry.deliveries.some(row => row.state === 'submitting'))) {
      this.mutate(data => {
        for (const entry of data.queue) if (entry.version === 1) for (const row of entry.deliveries) {
          if (row.state === 'submitting') { row.state = 'unknown'; row.reason = 'No durable provider response'; }
        }
      }, { allowMissing: false });
    }
    this.reconciled = true;
  }

  read({ allowMissing = true } = {}) { return readPushStore(this.file, { allowMissing }); }

  mutate(change, { allowMissing = true } = {}) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    return withFileMutationLock(this.file, () => {
      const data = this.read({ allowMissing }), previous = structuredClone(data), result = change(data);
      validatePushMutation(previous, data);
      const bytes = JSON.stringify(data), tmp = `${this.file}.${crypto.randomUUID()}.tmp`;
      let fd;
      try {
        fd = fs.openSync(tmp, 'wx', 0o600); fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
        fs.renameSync(tmp, this.file);
        const directory = fs.openSync(path.dirname(this.file), 'r');
        try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
        if (JSON.stringify(this.read({ allowMissing: false })) !== bytes) throw Error('Notification storage readback failed.');
        return result;
      } finally {
        if (fd !== undefined) fs.closeSync(fd);
        try { fs.unlinkSync(tmp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    }, { waitForWriter: true });
  }

  /** The bridge's own key pair, made once. The public half goes to the phone. */
  keys() {
    return this.mutate(data => {
    if (data.vapid?.privateKey && data.vapid?.publicKey) return data.vapid;
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const jwk = publicKey.export({ format: 'jwk' });
    const raw = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
    data.vapid = { privateKey: privateKey.export({ format: 'pem', type: 'pkcs8' }), publicKey: b64url(raw) };
    return data.vapid;
    });
  }

  subscribe(subscription, { ownerId = null, pickupVersion } = {}) {
    const endpoint = String(subscription?.endpoint || '');
    if (!validEndpoint(endpoint)) return { error: 'That is not a notification address.' };
    if (!(ownerId === null || typeof ownerId === 'string' && ownerId)) return { error: 'Notification owner identity is invalid.' };
    return this.mutate(data => {
      const previous = data.subscriptions.find(sub => sub.endpoint === endpoint && (sub.ownerId ?? null) === ownerId);
      const id = previous?.id || crypto.randomUUID();
      const pickup = pickupSubscription(previous, pickupVersion, ownerId);
      data.subscriptions = data.subscriptions.filter(sub => sub.endpoint !== endpoint);
      data.subscriptions.push({ id, endpoint, ownerId, at: previous?.at ?? this.now(), ...(pickup ? { pickup } : {}) });
      return { ok: true, id, ...(pickup ? { pickup } : {}) };
    });
  }

  /** Noam is looking at the app right now (the page says so while it is visible). */
  seen() { this.lastSeenVisible = this.now(); }

  /** The signed token a push service asks for (RFC 8292). */
  token(endpoint) {
    const { privateKey, publicKey } = this.keys();
    const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
    const claims = b64url(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(this.now() / 1000) + 12 * 3600, sub: 'mailto:termfleet@localhost' }));
    const signature = crypto.sign('sha256', Buffer.from(`${header}.${claims}`), { key: privateKey, dsaEncoding: 'ieee-p1363' });
    return { jwt: `${header}.${claims}.${b64url(signature)}`, publicKey };
  }

  /**
   * Queue a notification and wake the phone, unless Noam has the app open
   * (Grok Bot does not notify while the app is focused). `force` sends it anyway: a reminder
   * that a terminal still waits (an open PC tab is not Noam looking at that chat).
   */
  prepare(note, source) { return preparePush(this, note, source); }
  enqueueOnce(plan) { return enqueuePush(this, plan); }
  receipt(plan) { return pushReceipt(this, plan); }
  pending(ownerId, input) { return pendingPush(this, ownerId, input); }
  claim(ownerId, input) { return claimPush(this, ownerId, input); }
  presentationReceipt(ownerId, input) { return receiptPush(this, ownerId, input); }
  dispatchPending(options) { this.reconcileInterrupted(); return dispatchPush(this, options); }
  async notify(note) {
    // Housekeeping (nothing for Noam to do) stays off the phone; it is kept in the health record instead.
    if (!phoneWords(note)) { this.keepQuiet(note); return { queued: false, sent: 0, reason: 'housekeeping' }; }
    const plan = this.prepare(note);
    this.enqueueOnce(plan);
    const result = await this.dispatchPending({ id: plan.id });
    return !plan.force && this.now() - this.lastSeenVisible < 60000 ? { ...result, reason: 'app open' } : result;
  }

  /** Housekeeping notices that did not go to the phone: the last 50, for the health screen and diagnosis. */
  keepQuiet(note) {
    const file = path.join(path.dirname(this.file), 'quiet-notices.jsonl');
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      const kept = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-49) : [];
      kept.push(JSON.stringify({ at: this.now(), title: String(note.title || '').slice(0, 120), body: String(note.body || '').slice(0, 400) }));
      fs.writeFileSync(file, `${kept.join('\n')}\n`, { mode: 0o600 });
    } catch { /* a lost housekeeping line never blocks anything */ }
  }

  /** The last phone sign-up failure, kept for diagnosis. */
  noteProblem(text) { this.mutate(data => { data.lastProblem = { text: String(text).slice(0, 400), at: this.now() }; }); }

  /** Internal legacy accessor; the identity-free HTTP route exposes no content. */
  latest() { const entry = this.read().queue.at(-1); return entry ? { id: entry.id, title: entry.title, body: entry.body, url: entry.url, at: entry.at } : null; }
}
