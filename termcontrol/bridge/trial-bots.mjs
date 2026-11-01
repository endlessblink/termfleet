/**
 * S2.6b: the new chat base can run any configured bot, one integration per bot.
 * The coach keeps its original web addresses; any other bot is addressed by its id:
 *   screen  /app/trial/?bot=<id>          API  /api/trial-chat/b/<id>/...
 * Pure routing, so it can be checked without a bridge.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ID = /^[0-9a-f]{12}$/;

/** Which bot a trial request is for, and the URL the existing handler should see (null bot = the default/coach). */
export function routeTrialUrl(url) {
  const api = /^\/api\/trial-chat\/b\/([^/]+)(\/.*)?$/.exec(url.pathname);
  if (api) {
    if (!ID.test(api[1])) return { botId: null, invalid: true, url };
    const next = new URL(url); next.pathname = `/api/trial-chat${api[2] || ''}`;
    return { botId: api[1], url: next };
  }
  if ((url.pathname === '/app/trial' || url.pathname.startsWith('/app/trial/')) && url.searchParams.has('bot')) {
    const id = url.searchParams.get('bot');
    if (!ID.test(id)) return { botId: null, invalid: true, url };
    return { botId: id, url };
  }
  return { botId: null, url };
}

/** Bot ids named in the machine configuration (comma separated); ids that are not 12 hex characters are ignored. */
export function configuredBotIds(value) {
  return [...new Set(String(value || '').split(',').map((s) => s.trim()).filter((s) => ID.test(s)))];
}

/** The row flags for every bot the new base runs. Each integration answers for its own bot only. */
export function withNewBaseBots(listed, entries, archived, withNewBaseBot) {
  let out = listed;
  for (const { botId, state } of entries) out = withNewBaseBot(out, state, archived, botId);
  return out;
}

/**
 * The record folder of a bot other than the coach: `<root>/bot-<id>`, created on first use with only the settings the
 * "fresh copy at every start" path needs (D90). Nothing is imported and no process starts until the switch is turned on.
 */
export function seedBotRecordDirectory({ root, botId, bot }) {
  const directory = path.join(root, `bot-${botId}`);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, 'runtime.json');
  if (!fs.existsSync(file)) {
    const seed = { version: 1, bot: botId, cwd: bot.cwd, provider: 'claude', model: 'sonnet', helpers: 16, historySnapshot: createHash('sha256').update(`seed:${botId}`).digest('hex') };
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(seed), { mode: 0o600 }); fs.renameSync(temporary, file);
    // The transfer notes are written here; the real copy of the history is made fresh at every Start, so the digest is only a placeholder.
    fs.writeFileSync(path.join(directory, 'history-boundary.json'), JSON.stringify({ version: 1, snapshot: seed.historySnapshot, digest: createHash('sha256').update(`seed-digest:${botId}`).digest('hex'), audit: [] }), { mode: 0o600 });
  }
  return directory;
}

/**
 * Noam 1 Nov ("I want automatic move - I just want to see mockups before"): a bot moves to the new chat screen only after he has
 * approved how it looks. The approval is one small record: { approvedAt, screen, bots: ["<id>", ...] or "*" }. No record, no move.
 */
export function moveApproved(file, botId) {
  try {
    const a = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!a || !Number.isFinite(Date.parse(a.approvedAt)) || typeof a.screen !== 'string' || !a.screen) return false;
    return a.bots === '*' || (Array.isArray(a.bots) && a.bots.includes(botId));
  } catch { return false; }
}
