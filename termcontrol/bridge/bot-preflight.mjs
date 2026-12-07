// Checks before a bot starts work (research: preflight on wake, one plain ask before starting, never a failure
// halfway). Local checks only: nothing is sent anywhere and no plan is spent. Moved out of bots.mjs for S2.164.
//
// S2.164 / TF-265: the bot's own folders (project folder and extra folders) are looked at only by the
// folder-probe helper, off the bridge's thread (learnBotFolders runs before a turn); this reads its kept answers.
// A folder whose drive does not answer stops only this bot, with one plain Hebrew line; every other bot goes on.
import fs from 'node:fs';
import path from 'node:path';
import { folders as sharedFolders } from './folder-probe.mjs';

const providerName = (p) => (p === 'codex' ? 'Codex' : 'Claude');
const botFolders = (bot) => [bot?.cwd, ...(Array.isArray(bot?.extraRoots) ? bot.extraRoots : [])].filter((p) => typeof p === 'string' && path.isAbsolute(p));

/** Lets the helper look at the bot's folders (never waits more than its time limit per drive). */
// `fresh` (before a turn starts; S2.164 hole, 7 Dec): look again even at a folder seen answering a moment ago, since its drive
// may have stopped since. A screen refresh keeps the kept answers (a fresh look every 2 s per open chat would be a process each).
export async function learnBotFolders(bot, { folders = sharedFolders, fresh = false } = {}) {
  await folders.learn(botFolders(bot), { fresh });
  // The project folder's git save state for the hand-over note is warmed in the background after the looks, so a
  // hand-over usually finds it ready (otherwise it is looked at on first touch).
  const f = folders.fact(bot?.cwd);
  if (f.state === 'ok' && f.kind === 'dir') folders.learnGit(bot.cwd).catch(() => {});
}

/** The plain Hebrew line for a bot whose folder does not answer (no path, no codes: just which bot and which folder). */
export function folderNotAnsweringLine(bot, folder) {
  return `התיקייה "${path.basename(folder) || folder}" של הבוט ${bot.name} לא עונה כרגע, כנראה שהכונן שלה תקוע. הבוט הזה מחכה עד שהתיקייה תחזור לענות; שאר הבוטים ממשיכים לעבוד כרגיל.`;
}

/**
 * S2.164 hole (full usable run, 7 Dec): the Hebrew line above was written only by the check before a turn starts, so a bot
 * that was already working when its folder's drive stopped answering said nothing about it ("נראה שהבוט נתקע" only).
 * Now the moment a drive starts not answering, every bot with a folder on it gets that one line, working or not; once per
 * bot and folder until the drive answers again. Returns a function that stops it.
 */
export function tellWhenFoldersHang(bots, { folders = sharedFolders } = {}) {
  const told = new Set();
  return folders.onHung(() => {
    for (const key of [...told]) { const [, folder] = key.split('\u0000'); if (!folders.isHung(folder)) told.delete(key); }
    for (const bot of bots.list()) {
      const hung = hungBotFolder(bot, { folders });
      if (!hung || told.has(`${bot.id}\u0000${hung}`)) continue;
      told.add(`${bot.id}\u0000${hung}`);
      try { bots.append(bot.id, { role: 'note', text: folderNotAnsweringLine(bot, hung), folderNotAnswering: true }); } catch { /* the line is a courtesy; the bot's own checks still stop it */ }
    }
  });
}

/** True when the probe has seen the bot's project folder there (a folder, answering). */
export function foldersAnswer(bot, { folders = sharedFolders } = {}) {
  const f = folders.fact(bot?.cwd);
  return f.state === 'ok' && f.kind === 'dir' && !hungBotFolder(bot, { folders });
}

/** The first of the bot's folders whose drive is not answering right now, or null. */
export function hungBotFolder(bot, { folders = sharedFolders } = {}) {
  return folders.hungOf(botFolders(bot))[0] || null;
}

export function botPreflight(bot, provider, { bins, home, socket, folders = sharedFolders }) {
  const problems = [];
  const name = providerName(provider);
  if (!bins[provider]) problems.push({ code: 'brain-missing', provider, ask: `${name} is not installed where I can find it. Install it (or pick the other plan in the bot's settings), then tap Retry.` });
  // The login marker and the terminal socket live on the bridge's own disk, not in a bot's folder.
  const login = provider === 'codex' ? path.join(home, '.codex', 'auth.json') : path.join(home, '.claude', '.credentials.json');
  if (bins[provider] && !fs.existsSync(login)) problems.push({ code: 'signed-out', provider, ask: `${name} is not signed in on this computer. Sign in to ${name} once in a terminal, then tap Retry.` });
  const hung = hungBotFolder(bot, { folders });
  if (hung) problems.push({ code: 'folder-not-answering', ask: folderNotAnsweringLine(bot, hung) });
  const home_ = folders.fact(bot.cwd);
  if (!hung && home_.state === 'missing') problems.push({ code: 'folder-missing', ask: `${bot.name}'s home folder is gone. Pick a new one in its settings, then tap Retry.` });
  else if (home_.state === 'ok' && home_.kind !== 'dir') problems.push({ code: 'folder-missing', ask: `${bot.name}'s home folder is gone. Pick a new one in its settings, then tap Retry.` });
  if (home_.state === 'ok' && Number.isFinite(home_.free) && home_.free < 500 * 1024 * 1024) problems.push({ code: 'disk-full', ask: 'The disk is almost full (under 500 MB free). Free some space, then tap Retry.' });
  if (!fs.existsSync(socket)) problems.push({ code: 'terminals-down', ask: "TermFleet's terminal service isn't running, so I can't direct terminal agents. Open TermFleet, then tap Retry." });
  return { ok: problems.length === 0, problems };
}
