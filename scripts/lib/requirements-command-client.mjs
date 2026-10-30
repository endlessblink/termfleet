import { slug, normalizeRequirementOpenParts, ITEM_STATUSES } from '../../termcontrol/bridge/requirements.mjs';

const failure = () => ({ ok: false, code: 'requirements_write_unavailable', outcome: 'unconfirmed', message: 'The request command outcome is unconfirmed (requirements_write_unavailable). Retain the delivered answer and read the exact item with termfleet-asks show. Do not retry automatically; report the storage or transport blocker.' });
const notSent = () => ({ ok: false, code: 'requirements_caller_denied', outcome: 'not_written', message: 'The scoped bot request command was not sent: its authenticated caller or local host address is unavailable. No request changed.' });

function receiptMatches(result, args, botId) {
  const [status, id, ...tail] = args;
  const itemMatches = item => item && item.source === `bot:${botId}` && /^R-\d+$/.test(item.id)
    && Array.isArray(item.open) && Array.isArray(item.evidence) && Array.isArray(item.topics);
  if (status === 'topic') {
    const ids = id.split(',');
    return tail.length === 1 && result.items?.length === ids.length && ids.every(value =>
      result.items.some(item => itemMatches(item) && item.id === value && item.topics.includes(slug(tail[0]))));
  }
  const item = result.item;
  if (status === 'show') return tail.length === 0 && itemMatches(item) && item.id === id
    && ['new', ...ITEM_STATUSES].includes(item.status) && typeof item.note === 'string'
    && item.open.every(value => typeof value === 'string') && item.topics.every(value => typeof value === 'string')
    && item.evidence.every(value => value && typeof value.what === 'string' && Number.isFinite(value.at))
    && (item.statusRecordedAt == null || Number.isFinite(item.statusRecordedAt));
  if (!itemMatches(item) || item.id !== id || item.status !== status || !Number.isFinite(item.statusRecordedAt)) return false;
  const flags = {}, words = [];
  for (let i = 0; i < tail.length; i++) {
    if (tail[i].startsWith('--')) flags[tail[i]] = tail[++i];
    else words.push(tail[i]);
  }
  const note = words.join(' ').trim() || flags['--note'] || '';
  const open = normalizeRequirementOpenParts(flags['--open']?.split(/\s*;\s*/) || []);
  return item.note === note && (status !== 'partial' || JSON.stringify(item.open) === JSON.stringify(open))
    && (!flags['--evidence'] || item.evidence.some(value => value.what === flags['--evidence']))
    && (!flags['--artifact'] || (item.testing?.artifact === flags['--artifact'] && item.testing?.tryText === flags['--try']
      && item.testing?.expected === flags['--expected'] && item.testing?.kind === (flags['--test-kind'] || 'experience')));
}

/** The opaque host receipt travels only to the fixed local host endpoint, never a caller-supplied URL. */
export async function botRequirementsCommand(args, env = process.env, { fetch: request = globalThis.fetch } = {}) {
  const token = env.TERMFLEET_BOT_CALLER_TOKEN;
  const base = env.TERMFLEET_BOT_BRIDGE_URL || `http://127.0.0.1:${env.TC_PORT || '7810'}`;
  let target;
  try {
    target = new URL(base);
    if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || target.username || target.password
      || target.pathname !== '/' || target.search || target.hash) return notSent();
  } catch { return notSent(); }
  if (!/^[0-9a-f]{12}$/.test(env.TERMFLEET_BOT_ID || '') || !/^[0-9a-f]{64}$/.test(token || '')
    || !target.port) return notSent();
  try {
    const response = await request(`${target.origin}/api/bot/requirements/command`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json', 'X-Termfleet-Bot-Caller': token }, body: JSON.stringify({ args }),
    });
    const result = await response.json();
    if (typeof result?.ok !== 'boolean' || typeof result.message !== 'string' || (result.ok && !response.ok)) return failure();
    if (result.ok && !receiptMatches(result, args, env.TERMFLEET_BOT_ID)) return failure();
    return result;
  } catch { return failure(); }
}
