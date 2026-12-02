import { resolveBotCaller, BOT_CALLER_TOKEN_ENV } from '../../scripts/lib/bot-caller.mjs';

/** One attributed start door. Cookies, selected folders and request bodies never grant caller authority. */
export async function handleBotStart(req, res, { bots, isLocalhost, isLocalConnection, botCallerOptions, readJson, json }) {
  if (!isLocalhost || !isLocalConnection) return json(res, 403, { ok: false, reason: 'Local bot command required.' });
  let caller, body;
  try {
    caller = resolveBotCaller({ [BOT_CALLER_TOKEN_ENV]: req.headers['x-termfleet-bot-caller'] }, botCallerOptions);
    if (!caller) throw Error('missing caller');
  } catch { return json(res, 401, { ok: false, reason: 'This bot turn could not be confirmed, so nothing was started.' }); }
  // Full task files belong in the canonical record; previews and file pointers do not preserve them.
  try { body = await readJson(req, 1024 * 1024); } catch { return json(res, 400, { ok: false, reason: 'Invalid start request.' }); }
  if (body?.op === 'ask') return json(res, 200, bots.askStart(caller, body));
  if (body?.op === 'prepare') return json(res, 200, bots.prepareStart(caller, body));
  if (body?.op === 'delivery') return json(res, 200, bots.noteDelivery(caller.botId, body));
  if (body?.op === 'hand-off') return json(res, 200, { ok: bots.noteHandOff(caller.botId, body) });
  if (body?.op === 'settle' && typeof body.id === 'string') return json(res, 200, { ok: bots.settleStart(caller.botId, body) });
  return json(res, 400, { ok: false, reason: 'Invalid start request.' });
}
