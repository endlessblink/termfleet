import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Direct decision cards from the AI factory (Noam 2026-12-08, freeze exception "חריגה מההקפאה: כרטיס ישיר").
 *
 * The factory runner on this PC posts a decision (2-4 buttons) and later reads Noam's tap back. No bot and no AI
 * turn sits in between: the card waits in one "Factory" conversation on the phone, his tap is written here, and the
 * runner picks it up on its next loop.
 *
 * Storage is an append-only JSON-lines file: one "card" line when a card is made, then at most one "answer" or
 * "dismiss" line for it. The same id posted again returns the card that exists; it never makes a second card.
 */

export const VALUE = /^(approve|reject|retry|drop|own|route:[A-Za-z0-9._-]{1,64})$/;
const ID = /^[A-Za-z0-9._:-]{1,80}$/;
const LIMITS = { title: 80, text: 1200, label: 120, own: 2000 };

const defaultDir = () => process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
export const defaultKeyFile = () => process.env.TC_FACTORY_KEY_FILE || path.join(os.homedir(), '.config', 'termfleet', 'factory-key');

/** The shared secret the runner sends; made on first start (32 random bytes, base64url, owner-only). */
export function ensureFactoryKey(file = defaultKeyFile()) {
  try {
    const key = fs.readFileSync(file, 'utf8').trim();
    if (key) return key;
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const key = crypto.randomBytes(32).toString('base64url');
  try { fs.writeFileSync(file, key + '\n', { mode: 0o600, flag: 'wx' }); }
  catch (error) { if (error.code === 'EEXIST') return fs.readFileSync(file, 'utf8').trim(); throw error; }
  fs.chmodSync(file, 0o600);
  return key;
}

export function sameKey(given, key) {
  if (typeof given !== 'string' || !given || !key) return false;
  const a = crypto.createHash('sha256').update(given).digest(), b = crypto.createHash('sha256').update(key).digest();
  return crypto.timingSafeEqual(a, b);
}

const fail = (message) => ({ error: message });

/** A card exactly as the contract allows it, or the reason it is refused. */
export function validateDecision(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('Body must be a JSON object.');
  const { id, title, text = '', options, recommended = null, link = null } = body;
  if (typeof id !== 'string' || !ID.test(id)) return fail('id must be 1-80 letters, digits, dot, dash, colon or underscore.');
  if (typeof title !== 'string' || !title.trim() || title.length > LIMITS.title) return fail(`title is required, at most ${LIMITS.title} characters.`);
  if (typeof text !== 'string' || text.length > LIMITS.text) return fail(`text must be at most ${LIMITS.text} characters.`);
  if (!Array.isArray(options) || options.length < 2 || options.length > 4) return fail('options must hold 2 to 4 answers.');
  const clean = [];
  for (const option of options) {
    if (!option || typeof option.value !== 'string' || !VALUE.test(option.value)) return fail('Each option value must be approve, reject, retry, drop, own or route:<name>.');
    if (typeof option.label !== 'string' || !option.label.trim() || option.label.length > LIMITS.label) return fail(`Each option needs a label of at most ${LIMITS.label} characters.`);
    clean.push({ value: option.value, label: option.label.trim() });
  }
  if (new Set(clean.map((o) => o.value)).size !== clean.length) return fail('Option values must be different.');
  if (new Set(clean.map((o) => o.label)).size !== clean.length) return fail('Option labels must be different.');
  if (recommended !== null && !(Number.isInteger(recommended) && recommended >= 0 && recommended < clean.length)) return fail('recommended must be the index of one option.');
  if (link !== null) {
    let url;
    try { url = new URL(link); } catch { return fail('link must be an https address.'); }
    if (url.protocol !== 'https:' || url.username || url.password || String(link).length > 2000) return fail('link must be an https address.');
  }
  return { card: { id, title: title.trim(), text, options: clean, recommended, link } };
}

export class FactoryDecisions {
  constructor({ dir = defaultDir(), now = () => Date.now(), notify = null } = {}) {
    this.file = path.join(dir, 'factory-decisions.jsonl');
    this.now = now;
    this.notify = notify;
    this.cache = null;
  }

  /** Every card folded from the log, oldest first. A broken line is skipped, never fatal. */
  all() {
    let raw = '';
    try { raw = fs.readFileSync(this.file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (this.cache?.size === raw.length) return this.cache.cards;
    const byId = new Map();
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      let row;
      try { row = JSON.parse(line); } catch { continue; }
      if (row.type === 'card' && !byId.has(row.card?.id)) byId.set(row.card.id, { ...row.card, at: row.at, state: 'pending', answer: null });
      const card = byId.get(row.id);
      if (!card || card.state !== 'pending') continue;
      if (row.type === 'answer') { card.state = 'answered'; card.answer = row.answer; }
      if (row.type === 'dismiss') { card.state = 'dismissed'; card.dismissedAt = row.at; }
    }
    const cards = [...byId.values()];
    this.cache = { size: raw.length, cards };
    return cards;
  }

  get(id) { return this.all().find((card) => card.id === id) || null; }

  append(row) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const fd = fs.openSync(this.file, 'a', 0o600);
    try { fs.writeSync(fd, JSON.stringify(row) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    this.cache = null;
  }

  /** Make the card once. The same id again returns what exists and sends nothing. */
  post(body) {
    const checked = validateDecision(body);
    if (checked.error) return { status: 400, body: { error: checked.error } };
    const existing = this.get(checked.card.id);
    if (existing) return { status: 200, body: publicView(existing), created: false };
    this.append({ type: 'card', at: this.now(), card: checked.card });
    const card = this.get(checked.card.id);
    if (this.notify) {
      try {
        const sent = this.notify({ title: card.title.slice(0, 80), body: (card.text || card.options.map((o) => o.label).join(' · ')).slice(0, 240), url: '/#factory' });
        sent?.catch?.((error) => console.error('[factory push]', error.message));
      } catch (error) { console.error('[factory push]', error.message); }
    }
    return { status: 201, body: publicView(card), created: true };
  }

  /** Noam's tap: one of the card's options, or his own words. One answer per card. */
  answer(id, { value, text } = {}) {
    const card = this.get(id);
    if (!card) return { status: 404, body: { error: 'That decision no longer exists.' } };
    if (card.state !== 'pending') return { status: 409, body: { error: 'This decision was already answered.', ...publicView(card) } };
    let answer;
    if (value === 'own') {
      const words = typeof text === 'string' ? text.trim() : '';
      if (!words || words.length > LIMITS.own) return { status: 400, body: { error: 'Write an answer first.' } };
      answer = { value: 'own', label: words, at: this.now() };
    } else {
      const option = card.options.find((o) => o.value === value);
      if (!option) return { status: 400, body: { error: 'That answer is not on this card.' } };
      answer = { value: option.value, label: option.label, at: this.now() };
    }
    this.append({ type: 'answer', id, at: answer.at, answer });
    return { status: 200, body: publicView(this.get(id)) };
  }

  dismiss(id) {
    const card = this.get(id);
    if (!card) return { status: 404, body: { error: 'That decision no longer exists.' } };
    if (card.state !== 'pending') return { status: 409, body: { error: 'This decision was already answered.', ...publicView(card) } };
    this.append({ type: 'dismiss', id, at: this.now() });
    return { status: 200, body: publicView(this.get(id)) };
  }

  list(state = null) { return this.all().filter((card) => !state || card.state === state).map(publicView); }

  /** What the phone draws: the full cards, newest last. */
  cards(limit = 100) { return this.all().slice(-limit).map((card) => ({ ...card })); }
  pendingCount() { return this.all().filter((card) => card.state === 'pending').length; }
}

export const publicView = (card) => ({ id: card.id, state: card.state, answer: card.answer || null });
