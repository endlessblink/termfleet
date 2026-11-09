// S2.95: a bot whose engine stays running between messages cannot get per-message values through its environment
// (the environment is fixed when the engine starts). The bridge writes them to one private file per bot before each
// turn, and every bot command reads them from there. Only these names, only for this bot, only from a private file.
import fs from 'node:fs';

export const TURN_ENV_FILE = 'TERMFLEET_BOT_TURN_ENV';
export const TURN_ENV_KEYS = ['TERMFLEET_BOT_CALLER_TOKEN', 'TERMFLEET_BOT_BRIDGE_URL', 'TERMFLEET_BOT_TURN_ID', 'TERMFLEET_BOT_GENERATION_ID',
  'TERMFLEET_REQUIREMENTS_ADVISORY', 'TERMFLEET_BOT_TURN_STARTED_AT'];

/** Bridge side: this turn's values, replacing the last turn's. Written whole, then moved into place. */
export function writeTurnEnv(file, botId, values = {}) {
  const env = {};
  for (const key of TURN_ENV_KEYS) if (typeof values[key] === 'string' && values[key]) env[key] = values[key];
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify({ version: 1, botId, at: Date.now(), env }), { mode: 0o600 });
  fs.renameSync(temporary, file);
  return env;
}

/** Command side: put this turn's values into env. A missing, shared, foreign or malformed file changes nothing. */
export function applyTurnEnv(env = process.env, { uid = process.getuid?.() } = {}) {
  const file = env[TURN_ENV_FILE];
  if (!file) return false;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || (stat.mode & 0o077) || (uid !== undefined && stat.uid !== uid)) return false;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data?.version !== 1 || !data.botId || data.botId !== env.TERMFLEET_BOT_ID || !data.env || typeof data.env !== 'object') return false;
    // The file is the whole truth for these names: a value the turn does not carry must not survive from an older turn.
    for (const key of TURN_ENV_KEYS) { if (typeof data.env[key] === 'string' && data.env[key]) env[key] = data.env[key]; else delete env[key]; }
    return true;
  } catch { return false; }
}
