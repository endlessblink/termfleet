// Local presentation preferences only: no bot activity or owner answer changes.
const CLOSED_GROUPS = 'termcontrol.closed-chat-groups.v1';
const DISMISSED_STATUS = 'termcontrol.dismissed-attention.v1';
const validId = id => typeof id === 'string' && /^[0-9a-f]{12}$/.test(id);
function requireId(id) { if (!validId(id)) throw new TypeError('Unknown chat identity.'); }
function stored(storage, key, fallback) {
  const raw = storage.getItem(key);
  try { return JSON.parse(raw) ?? fallback; } catch { return fallback; }
}
function read(storage, key, fallback) {
  try { return stored(storage, key, fallback); } catch { return fallback; }
}
function write(storage, key, value) { storage.setItem(key, JSON.stringify(value)); }
function statusMap(storage, strict = false) {
  const value = (strict ? stored : read)(storage, DISMISSED_STATUS, {});
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).filter(([id, key]) => validId(id) && typeof key === 'string' && key.length)) : {};
}
function stable(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
}
export function closedChatGroups(storage) {
  const saved = read(storage, CLOSED_GROUPS, []);
  return Array.isArray(saved) ? [...new Set(saved.filter(validId))] : [];
}
export function setChatGroupClosed(storage, id, closed) {
  requireId(id);
  if (typeof closed !== 'boolean') throw new TypeError('Choose whether to close the chat.');
  const saved = stored(storage, CLOSED_GROUPS, []);
  const ids = new Set(Array.isArray(saved) ? saved.filter(validId) : []);
  if (closed) ids.add(id); else ids.delete(id);
  write(storage, CLOSED_GROUPS, [...ids]);
  return true;
}
export function attentionStatusKey(bot, attention) {
  if (!bot || !validId(bot.id) || attention?.kind !== 'status') return null;
  try {
    // Observation counts/times and repeated source errors are not new results.
    // Only an explicit result identity or a meaningful status change can recur.
    return statusIdentity({ id: bot.id, helperDelivery: bot.helperDelivery,
      label: attention.label, text: attention.text, details: attention.details });
  } catch { return null; }
}
function statusIdentity(value) {
  return stable({ id: value.id, resultId: value.helperDelivery?.resultId ?? value.resultId ?? null,
    label: value.label, text: value.text,
    details: [...new Set(Array.isArray(value.details) ? value.details : [])].sort() });
}
export function dismissedAttention(storage, id, key) {
  if (!validId(id) || typeof key !== 'string' || !key.length) return false;
  const saved = statusMap(storage)[id];
  if (saved === key) return true;
  // Preserve dismissals written before semantic status identities were added.
  try { const old = JSON.parse(saved); return old.id === id && statusIdentity(old) === key; }
  catch { return false; }
}
export function dismissAttention(storage, id, key) {
  requireId(id);
  if (typeof key !== 'string' || !key.length) throw new TypeError('Only a current status can be dismissed.');
  write(storage, DISMISSED_STATUS, { ...statusMap(storage, true), [id]: key });
  return true;
}
export function resetDismissedAttention(storage, id) {
  requireId(id);
  const saved = statusMap(storage, true);
  delete saved[id];
  if (Object.keys(saved).length) write(storage, DISMISSED_STATUS, saved);
  else storage.removeItem(DISMISSED_STATUS);
}
