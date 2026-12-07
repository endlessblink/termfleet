// Noam 2026-11-01 (R-21773): "the fact it cant write there is an issue no?" - chosen: the bot asks with an Allow button.
// A bot writes only in its own folder. When it needs another folder it ends a reply with [access: /folder]; Noam gets a card with
// Allow / Not now; Allow adds that folder to what the bot may write. Pure helpers plus the path rules.
import { folders } from './folder-probe.mjs';
import os from 'node:os';
import path from 'node:path';
import { matchReplyProse } from './reply-contract.mjs';

const FORBIDDEN_PARTS = new Set(['.ssh', '.gnupg', '.aws', '.config', '.claude', '.codex', '.kube', '.docker', '.password-store', '.local', 'node_modules']);

// S2.164: whether a folder is there is answered by the folder-probe helper, off the bridge's thread; callers
// let it look first (learnAccessPaths), and a folder whose drive does not answer counts as not available.
const knownDir = (p) => { const f = folders.fact(p); return f.state === 'ok' && f.kind === 'dir'; };

/** Lets the helper look at these folders before validAccessPath is asked about them. */
export async function learnAccessPaths(raws) {
  await folders.learn(raws.map((raw) => String(raw || '').trim().replace(/^["'`]|["'`]$/g, '')).filter((p) => p.startsWith('/') && !p.includes('\0')));
}

const TYPED_PATH = /(?:^|[\s"'`(\[])((?:\/|~\/)[^\s"'`)\],;!?]+)/g;
/**
 * Lets the helper look, before a request is handled, at the folders it names: a new or changed bot folder, folders
 * typed in a message (project-folder binding), a folder he allows, and the bot's own folders.
 */
export async function learnRequestFolders(route, body, readBot) {
  const paths = [];
  if ((route === '/api/bots' || route === '/api/bot/update') && typeof body?.cwd === 'string') paths.push(body.cwd);
  if (route === '/api/bot/send' && body?.id) {
    for (const m of String(body.text || '').matchAll(TYPED_PATH)) paths.push(m[1].replace(/[.,!?:;)"'`\]]+$/, ''));
    let bot = null; try { bot = readBot(body.id); } catch { /* no such bot */ }
    if (bot?.pendingAccess) paths.push(...[].concat(bot.pendingAccess.paths || bot.pendingAccess.path || []));
    if (bot) paths.push(bot.cwd, ...(Array.isArray(bot.extraRoots) ? bot.extraRoots : []));
  }
  const home = os.homedir();
  await learnAccessPaths(paths.filter((p) => typeof p === 'string').map((p) => (p === '~' ? home : p.startsWith('~/') ? path.join(home, p.slice(2)) : p)));
}

/** The folder when it may be offered to Noam at all; otherwise null. */
export function validAccessPath(raw, { home = os.homedir(), isDir = knownDir } = {}) {
  const text = String(raw || '').trim().replace(/^["'`]|["'`]$/g, '');
  if (!text.startsWith('/') || text.includes('\0') || text.split('/').includes('..')) return null;
  const folder = path.resolve(text);
  if (folder === '/' || folder === home || path.dirname(folder) === '/') return null;
  const rel = folder.startsWith(home + '/') ? folder.slice(home.length + 1) : folder.slice(1);
  if (rel.split('/').some((part) => FORBIDDEN_PARTS.has(part))) return null;
  if (folder.split('/').filter(Boolean).length < 3) return null;
  return isDir(folder) ? folder : null;
}

/** [access: /folder] taken out of a reply. */
export function takeAccessBlock(text) {
  const t = String(text || '');
  const m = matchReplyProse(t, /\s*\[access:\s*([^\]\n]+)\]/i);
  if (!m) return { text: t, path: null };
  return { text: (t.slice(0, m.index) + t.slice(m.index + m[0].length)).trim(), path: m[1].trim() };
}

/** Every [access: /folder] line taken out of a reply (pc-helper 9 Nov: three lines, only one was read and the rest showed raw). */
export function takeAccessBlocks(text) {
  let rest = String(text || '');
  const paths = [];
  for (let i = 0; i < 12; i++) { const one = takeAccessBlock(rest); if (!one.path) break; paths.push(one.path); rest = one.text; }
  return { text: rest, paths };
}

/** The Allow card text in the question-block form the chat already turns into buttons. One folder or several. */
export function accessQuestion(botName, folders, hebrew) {
  const list = [].concat(folders).join(', ');
  return hebrew
    ? `[question]\nלאפשר ל־${botName} לכתוב בתיקייה ${list}?\n- אפשר\n- לא עכשיו\n[/question]`
    : `[question]\nAllow ${botName} to write in ${list}?\n- Allow\n- Not now\n[/question]`;
}

const ALLOW_OPTION = /^\s*(?:allow|approve|grant)\b|^\s*(?:אפשר|לאפשר|אשר|מאשר)(?![\u0590-\u05ff])/i;
const ACCESS_TALK = /\b(?:access|folders?|director(?:y|ies)|write|permission)\b|גישה|תיקי|הרשא|לכתוב/i;
/**
 * S2.92 (Noam R-25939, and pc-helper 9 Nov 23:26: he tapped Allow and nothing was granted). Pure.
 * A reply that can only end in a dead Allow is caught before it shows:
 *  - it asks for a folder that can never be opened from the chat (settings folders, or one that does not exist);
 *  - it draws its own question card with an Allow option about access: only the real folder card grants anything.
 * Returns { kind, instruction, refused } or null.
 */
export function accessDeadEnd({ text = '', question = null } = {}, { valid = validAccessPath } = {}) {
  const { paths } = takeAccessBlocks(text);
  const refused = paths.filter((folder) => !valid(folder));
  if (refused.length) return { kind: 'protected-folder', refused, instruction: `[Reply contract] Your last reply asked for access to ${refused.join(', ')}. ${refused.length > 1 ? 'Those folders are' : 'That folder is'} protected (a settings folder such as .claude, .config or .codex) or does not exist, so no Allow card can ever be shown for it and an Allow from Noam grants nothing. Do not ask for it again and do not tell him access is waiting. Write the answer again now, in at most 4 short plain lines: say that this one step must be done in a place a bot may not write, then ask Noam with ONE question card whether to hand exactly that step to a terminal agent, which can write there; give the choices, your default, and what happens if he does not answer. Any other folder you still need keeps its own [access: /full/folder] line. Do not repeat the work.` };
  if (question && !paths.length && (question.options || []).some((option) => ALLOW_OPTION.test(String(option))) && ACCESS_TALK.test(`${question.text || ''} ${text}`))
    return { kind: 'fake-allow', refused: [], instruction: '[Reply contract] Your last reply drew its own question card with an Allow choice about folder access. That card grants nothing: Noam taps Allow and you still cannot write. The only real Allow is the folder card the chat makes from an [access: /full/folder] line, one line per folder, at the end of the reply. Write the answer again now with those lines and no question card. If a folder is a protected settings folder (.claude, .config, .codex), access from the chat is impossible: instead ask with one question card whether to hand that step to a terminal agent. Do not repeat the work.' };
  return null;
}

export const isAllow = (text) => /^\s*(?:allow|אפשר|מאשר|מאשרת)\s*[.!]?\s*$/i.test(String(text || ''));
