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
export async function learnBotFolders(bot, { folders = sharedFolders, waitForGit = false } = {}) {
  await folders.learn(botFolders(bot));
  // The project folder's git save state for the hand-over note, after the looks and in the background, so a slow
  // git never delays opening a chat or starting a turn.
  const f = folders.fact(bot?.cwd);
  if (f.state !== 'ok' || f.kind !== 'dir') return;
  const git = folders.learnGit(bot.cwd).catch(() => {});
  if (waitForGit) await git;
}

/** The plain Hebrew line for a bot whose folder does not answer (no path, no codes: just which bot and which folder). */
export function folderNotAnsweringLine(bot, folder) {
  return `התיקייה "${path.basename(folder) || folder}" של הבוט ${bot.name} לא עונה כרגע, כנראה שהכונן שלה תקוע. הבוט הזה מחכה עד שהתיקייה תחזור לענות; שאר הבוטים ממשיכים לעבוד כרגיל.`;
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
