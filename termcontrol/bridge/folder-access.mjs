// Noam 2026-11-01 (R-21773): "the fact it cant write there is an issue no?" - chosen: the bot asks with an Allow button.
// A bot writes only in its own folder. When it needs another folder it ends a reply with [access: /folder]; Noam gets a card with
// Allow / Not now; Allow adds that folder to what the bot may write. Pure helpers plus the path rules.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { matchReplyProse } from './reply-contract.mjs';

const FORBIDDEN_PARTS = new Set(['.ssh', '.gnupg', '.aws', '.config', '.claude', '.codex', '.kube', '.docker', '.password-store', '.local', 'node_modules']);

/** The folder when it may be offered to Noam at all; otherwise null. */
export function validAccessPath(raw, { home = os.homedir(), isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } } } = {}) {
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

/** The Allow card text in the question-block form the chat already turns into buttons. */
export function accessQuestion(botName, folder, hebrew) {
  return hebrew
    ? `[question]\nלאפשר ל־${botName} לכתוב בתיקייה ${folder}?\n- אפשר\n- לא עכשיו\n[/question]`
    : `[question]\nAllow ${botName} to write in ${folder}?\n- Allow\n- Not now\n[/question]`;
}

export const isAllow = (text) => /^\s*(?:allow|אפשר|מאשר|מאשרת)\s*[.!]?\s*$/i.test(String(text || ''));
