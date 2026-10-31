import path from 'node:path';
import os from 'node:os';
import { createHostScopeIntake } from './assignment-scope-intake.mjs';
import { uploadDir } from './uploads.mjs';

/** Declared manager work roots, not universal filesystem confinement. Ordinary
 * Claude tools and inherited Codex hooks/plugins can act as the host UID. Like
 * existing owner receipts/config, grant integrity assumes trusted host files;
 * this check catches an accidentally bot-writable grant location. Native child
 * execution has a separate mandatory restricted-launch enforcement boundary.
 */
export function knownManagerWriteRoots(bots, env = process.env) {
  if (!bots || typeof bots.list !== 'function' || typeof bots.read !== 'function' || !path.isAbsolute(bots.dir || '')) throw new Error('Manager source unavailable.');
  const config = env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
  const runtime = env.XDG_RUNTIME_DIR || `/run/user/${process.getuid()}`;
  const roots = [bots.dir, path.join(config, 'bots'), env.TC_BOTS_HOME || path.join(os.homedir(), 'TermFleet', 'bots'),
    path.join(os.homedir(), '.local/share/terminal-workspace'), path.join(runtime, 'terminal-workspace'), uploadDir()];
  const listed = bots.list();
  if (!Array.isArray(listed)) throw new Error('Manager inventory unavailable.');
  for (const summary of listed) {
    const bot = bots.read(summary.id);
    if (!bot || !path.isAbsolute(bot.cwd || '')) throw new Error('Manager checkout coverage unavailable.');
    roots.push(bot.cwd);
  }
  if (typeof bots.reqDir === 'function') roots.push(bots.reqDir());
  if (roots.some(root => !path.isAbsolute(root || ''))) throw new Error('Manager write-root source unavailable.');
  return [...new Set(roots)];
}

/** Install only on authenticated owner intake. No caller selects origin, roots,
 * runtime flags or authorization storage; manager/routine routes cannot issue.
 */
export function createAuthenticatedScopeIntake({ getBots, readWorkspace, env = process.env, origin = 'authenticated-app' }) {
  if (typeof getBots !== 'function' || typeof readWorkspace !== 'function'
    || !['authenticated-app', 'controlled-e2e'].includes(origin)) throw new Error('Authenticated host composition required.');
  const config = env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
  return ({ bot, msg, items, scopeIntent }) => {
    const host = createHostScopeIntake({ directory: path.join(config, 'scope-authorizations'), readWorkspace,
      readBotWritableRoots: () => knownManagerWriteRoots(getBots(), env) });
    return host.issue({ bot, msg, items, intent: scopeIntent, origin });
  };
}

/** Read the same original host record; observation/advice cannot create one. */
export function createAuthenticatedScopeLookup({ getBots, readWorkspace, env = process.env }) {
  if (typeof getBots !== 'function' || typeof readWorkspace !== 'function') throw new Error('Authenticated host composition required.');
  const config = env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
  return binding => {
    try {
      return createHostScopeIntake({ directory: path.join(config, 'scope-authorizations'), readWorkspace,
        readBotWritableRoots: () => knownManagerWriteRoots(getBots(), env) }).find(binding);
    } catch { return null; }
  };
}
