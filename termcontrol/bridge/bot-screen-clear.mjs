// S2.161 design D (Noam's button, 7 Dec 2026): "לנקות את המסך". One per-chat mark, "cleared at", kept in the bot's
// own state folder next to read.json (the chat's other view state), so every screen, phone or computer, after a
// reload too, draws the same chat. It is view state only: the conversation record, the queue and the bot's memory
// are never touched, and 0 means "show everything".
import fs from 'node:fs';
import path from 'node:path';

const FILE = 'screen.json';

/** When this chat's screen was cleared (ms), or 0. */
export function screenClearedAt(folder) {
  try { return Math.max(0, Number(JSON.parse(fs.readFileSync(path.join(folder, FILE), 'utf8')).clearedAt) || 0); } catch { return 0; }
}

/** Sets the mark (a time) or removes it (0). Written whole, then moved into place. */
export function setScreenCleared(folder, at) {
  const clearedAt = Math.max(0, Number(at) || 0);
  const file = path.join(folder, FILE), tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ clearedAt }), { mode: 0o600 });
  fs.renameSync(tmp, file);
  return clearedAt;
}

/**
 * The screen's copy of a chat view, with this chat's mark (GET /api/bot only). The mark is added here, where the
 * chat is prepared for a screen, never in the core chat read: what the bot is given as history never sees it.
 */
export function withScreenMark(view, folder) {
  return view ? { ...view, screenClearedAt: screenClearedAt(folder) } : view;
}

/** POST /api/bot/screen { id, cleared: true | false }: sets the mark to now, or removes it. */
export function screenRoute(bots, body) {
  const id = String(body?.id || '');
  if (!bots.read(id)) return { status: 404, body: { error: 'That bot no longer exists.' } };
  const clearedAt = setScreenCleared(bots.folder(id), body?.cleared ? bots.now() : 0);
  return { status: 200, body: { ok: true, screenClearedAt: clearedAt } };
}
