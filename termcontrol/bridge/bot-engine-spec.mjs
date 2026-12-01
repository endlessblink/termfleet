import path from 'node:path';
import { gentleCommand } from '../../scripts/lib/cpu-priority.mjs';
import { TURN_ENV_FILE, TURN_ENV_KEYS } from '../../scripts/lib/turn-env.mjs';
import { engineEnabledFor } from './codex-engine.mjs';

// Build the engine configuration here; publish its per-request context only after
// that request owns the engine. Queued work must not replace a running caller.
export function botEngineSpec({ bot, command, childEnvironment, scopeUnit, logPath, noEngine, env }) {
  if (noEngine || bot.provider !== 'codex' || !command.engine || !logPath || !engineEnabledFor(bot.id, { env })) return null;
  const file = path.join(path.dirname(logPath), 'turn-env.json');
  const engineEnv = { ...childEnvironment, [TURN_ENV_FILE]: file };
  const values = {};
  for (const key of TURN_ENV_KEYS) {
    if (typeof engineEnv[key] === 'string') values[key] = engineEnv[key];
    delete engineEnv[key];
  }
  const args = ['app-server', ...command.engine.config];
  const wrapped = scopeUnit ? gentleCommand(command.bin, args, { unit: scopeUnit.replace('termfleet-bot-', 'termfleet-engine-') }) : { bin: command.bin, args };
  return { ...command.engine, bin: wrapped.bin, args: wrapped.args, cwd: command.cwd || bot.cwd, env: engineEnv,
    key: JSON.stringify([command.bin, command.engine.config, command.cwd || bot.cwd]), turnEnv: { file, values } };
}
