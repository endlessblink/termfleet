import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_PROVIDER_COMMANDS = {
  codex: 'codex',
  claude: 'claude',
  opencode: 'opencode',
  agy: 'agy',
};

export function providersConfigFile({ env = process.env, home = os.homedir() } = {}) {
  if (env.TERMFLEET_PROVIDERS_CONFIG) return env.TERMFLEET_PROVIDERS_CONFIG;
  return path.join(home, '.config', 'termfleet', 'providers.json');
}

export function readProvidersConfig(options = {}) {
  const file = providersConfigFile(options);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function splitCommandLine(command) {
  const tokens = [];
  let current = '';
  let quote = null;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < command.length) {
        current += command[++i];
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

export function resolveProviderCommand(provider, { config = readProvidersConfig(), env = process.env } = {}) {
  const raw = (typeof config?.[provider]?.command === 'string' && config[provider].command.trim())
    || DEFAULT_PROVIDER_COMMANDS[provider]
    || provider;
  const parts = splitCommandLine(raw);
  const bin = parts[0] || DEFAULT_PROVIDER_COMMANDS[provider] || provider;
  const expandedBin = bin.startsWith('~/') ? path.join(env.HOME || os.homedir(), bin.slice(2)) : bin;
  return {
    command: raw,
    bin: expandedBin,
    args: parts.slice(1),
  };
}
