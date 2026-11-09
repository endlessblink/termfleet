#!/usr/bin/env node
// S2.82: a /goal for one project must not be set in a session of another project (it blocked every turn end for 9 turns,
// 9 Nov). Runs on every prompt; only a /goal that names another known project is refused. Projects are data:
// scripts/lib/project-scopes.json.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const loadScopes = () => { try { return JSON.parse(readFileSync(path.join(here, 'lib', 'project-scopes.json'), 'utf8')); } catch { return []; } };

export function decideGoalScope({ prompt = '', cwd = '', scopes = loadScopes() } = {}) {
  const match = /^\s*\/goal\s+([\s\S]+)$/i.exec(String(prompt));
  if (!match || /^clear\b/i.test(match[1].trim())) return { ok: true };
  const here = scopes.find((scope) => (scope.cwdIncludes || []).some((part) => String(cwd).includes(part)));
  if (!here) return { ok: true };
  const named = scopes.filter((scope) => scope !== here && new RegExp(scope.textPattern, 'i').test(match[1]));
  const ownMention = new RegExp(here.textPattern, 'i').test(match[1]);
  if (!named.length || ownMention) return { ok: true };
  return { ok: false, message: `This goal is for the ${named[0].name}, but this session is in ${here.name}. A goal that cannot be met here blocks every turn end. Set it in the ${named[0].name} session, or word it for ${here.name}.` };
}

const startedAsCommand = (() => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (startedAsCommand) {
  try {
    const payload = JSON.parse(readFileSync(0, 'utf8') || '{}');
    const r = decideGoalScope({ prompt: payload.prompt, cwd: payload.cwd || process.cwd() });
    if (!r.ok) process.stdout.write(JSON.stringify({ decision: 'block', reason: r.message }) + '\n');
  } catch { /* a broken gate never blocks a prompt */ }
}
