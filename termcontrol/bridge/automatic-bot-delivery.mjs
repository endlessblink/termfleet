import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createHeldDeliveryResolver } from './held-messages.mjs';
import { chatStore, parseLines } from './chat-store.mjs';

const digest = text => createHash('sha256').update(text).digest('hex');
const validSource = reference => ['routine', 'room'].includes(reference?.kind)
  && typeof reference.source_id === 'string' && reference.source_id.trim().length > 0;
/** The routine an automatic send came from (TF-224): source_id is `<routine id>:<due time>`. */
export const routineOf = reference => reference?.kind === 'routine' && typeof reference.source_id === 'string' && reference.source_id.includes(':')
  ? { id: reference.source_id.slice(0, reference.source_id.lastIndexOf(':')) } : null;
const validId = id => typeof id === 'string' && /^[0-9a-f]{12}$/.test(id);
const sendIdentity = (reference, receiver) => 'auto-' + digest(JSON.stringify([
  reference.kind, reference.source_id, reference.pane_id,
  receiver.bot_id, receiver.generation_id,
]));

/** Bind the pending write to one occurrence and one current chat incarnation. */
export function prepareAutomaticBotDelivery(pane, text, reference, bot) {
  const id = String(pane?.id || '').slice(4);
  if (!String(pane?.id || '').startsWith('bot:') || !validId(id) || !validSource(reference)
    || reference.pane_id !== pane.id || bot?.id !== id
    || typeof bot.generationId !== 'string' || !bot.generationId
    || typeof text !== 'string' || !text.trim()) return null;
  const receiver = { version: 1, bot_id: id, generation_id: bot.generationId, text_sha256: digest(text) };
  receiver.send_id = sendIdentity(reference, receiver);
  return { sendId: receiver.send_id, reference: { ...reference, bot_delivery: receiver } };
}

/** Read only the named receiver. Missing evidence is UNKNOWN, never permission to replay. */
export function createAutomaticBotDeliveryResolver({ botsDir, held = createHeldDeliveryResolver() }) {
  // S2.35: a held-terminal delivery is proven from the receiver's own session record; bot-chat deliveries from the chat.
  return pending => pending?.reference?.kind === 'held' ? held(pending) : botDelivery(pending);
  function botDelivery(pending) {
    const reference = pending?.reference, receiver = reference?.bot_delivery;
    if (pending?.kind !== 'delivery' || !validSource(reference) || receiver?.version !== 1
      || !validId(receiver.bot_id) || reference.pane_id !== `bot:${receiver.bot_id}`
      || typeof receiver.generation_id !== 'string' || !receiver.generation_id
      || !/^[0-9a-f]{64}$/.test(receiver.text_sha256)
      || receiver.send_id !== sendIdentity(reference, receiver)) return null;
    try {
      const folder = path.join(botsDir, receiver.bot_id);
      const current = () => {
        const bot = JSON.parse(fs.readFileSync(path.join(folder, 'bot.json'), 'utf8'));
        return bot?.id === receiver.bot_id && bot.generationId === receiver.generation_id;
      };
      if (!current()) return null;
      const rows = parseLines(chatStore(folder).text());
      const matches = rows.filter(row => row.sendId === receiver.send_id);
      if (matches.length !== 1) return null;
      const row = matches[0];
      if (typeof row.id !== 'string' || !row.id || row.role !== 'operator' || !(row.origin === 'system' || (reference.kind === 'routine' && row.origin === 'routine'))
        || rows.filter(other => other.id === row.id).length !== 1
        || row.deleted || row.held || row.scopeRequested || typeof row.text !== 'string'
        || digest(row.text) !== receiver.text_sha256 || !current()) return null;
      return `bot-message:${row.id}`;
    } catch { return null; }
  }
}

export function automaticBotDeliveryReceipt(result, reference, botsDir) {
  if (!result?.ok || result.held || result.uncertain || typeof result.message?.id !== 'string') return null;
  const receipt = createAutomaticBotDeliveryResolver({ botsDir })({ kind: 'delivery', reference });
  return receipt === `bot-message:${result.message.id}` ? receipt : null;
}
