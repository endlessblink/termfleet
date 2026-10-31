import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { createHostScopeIntake } from '../../termcontrol/bridge/assignment-scope-intake.mjs';
import { readWorkspace } from '../../termcontrol/bridge/inventory.mjs';
import { findOwnerWords } from '../../termcontrol/bridge/owner-words.mjs';
import { loadLedger, ledgerDir } from '../../termcontrol/bridge/requirements.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Current source reads only. Neither this client nor the manager can issue a grant. */
export function readAssignmentScopeSources(caller, input, { env = process.env, readWorkspaceSource = readWorkspace } = {}) {
  if (!caller?.botFolder || !caller.generationId) throw new Error('A current generation-bound bot caller is required.');
  const bot = JSON.parse(fs.readFileSync(path.join(caller.botFolder, 'bot.json'), 'utf8'));
  if (bot.id !== caller.botId || bot.generationId !== caller.generationId) throw new Error('The bot generation changed.');
  const messages = fs.readFileSync(path.join(caller.botFolder, 'chat.jsonl'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  const config = env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
  const botRoot = path.join(config, 'bots');
  const roots = [botRoot, env.TC_BOTS_HOME || path.join(os.homedir(), 'TermFleet/bots'), ledgerDir(env),
    path.join(os.homedir(), '.cache/termfleet'), path.join(os.homedir(), '.local/share/terminal-workspace'),
    path.join(env.XDG_RUNTIME_DIR || `/run/user/${process.getuid()}`, 'terminal-workspace')];
  // Check declared custom checkout roots of every ordinary bot. This is not
  // universal tool/hook filesystem confinement; host files remain trusted.
  // A read failure makes typed authority unavailable.
  let grant = null;
  try {
    for (const entry of fs.readdirSync(botRoot, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw new Error('Unknown bot root.');
      if (!entry.isDirectory()) continue;
      const value = JSON.parse(fs.readFileSync(path.join(botRoot, entry.name, 'bot.json'), 'utf8'));
      if (value.cwd) roots.push(value.cwd);
    }
    if (bot.cwd) roots.push(bot.cwd);
    const host = createHostScopeIntake({ directory: path.join(config, 'scope-authorizations'), readWorkspace: readWorkspaceSource,
      readBotWritableRoots: () => roots });
    grant = host.find({ botId: bot.id, generationId: bot.generationId, ownerRef: input.ownerRef });
  } catch { /* no incomplete coverage is promoted to authority */ }
  const savedOwner = messages.find(message => message.id === input.ownerRef && message.role === 'operator' && !message.deleted);
  if (grant && (!savedOwner || grant.ownerTextSha256 !== hash(savedOwner.text))) grant = null;
  const signed = findOwnerWords(input.ownerRef, { botId: bot.id, base: config });
  const owner = grant && savedOwner ? { id: savedOwner.id, botId: bot.id, text: savedOwner.text }
    : signed;
  return { botId: bot.id, generationId: bot.generationId, issuingTurnId: bot.inflight?.issuingTurnId ?? null,
    ownerMessageId: messages.findLast(message => message.role === 'operator')?.id || null, owner,
    items: [...loadLedger({ dir: ledgerDir(env) }).items.values()].filter(item => input.requestIds.includes(item.id)),
    scopeGrant: grant, target: input.target ?? null };
}
