// The models Noam can pick for a bot, per engine, each with a short plain Hebrew hint.
// Claude: a fixed list. Codex: the newest models its own local cache lists (no network call).
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const CLAUDE = [['haiku', 'Haiku', 'מהיר וחסכוני'], ['sonnet', 'Sonnet', 'מאוזן, לרוב העבודה'], ['opus', 'Opus', 'הכי חזק, המכסה נגמרת מהר']];
const CODEX_HINTS = [[/luna/, 'מהיר וחסכוני'], [/sol/, 'מאוזן, לרוב העבודה'], [/astra/, 'הכי חזק, המכסה נגמרת מהר'], [/terra/, 'טוב בתמונות']];

export function codexModels(file = process.env.AGENTD_CODEX_MODELS || join(homedir(), '.codex', 'models_cache.json')) {
  try {
    if (!existsSync(file)) return [];
    const list = JSON.parse(readFileSync(file, 'utf8')).models || [];
    return list.filter(m => m.slug && m.visibility !== 'hide' && !/review/.test(m.slug)).slice(0, 3)
      .map(m => ({ id: m.slug, label: m.display_name || m.slug, hint: CODEX_HINTS.find(([re]) => re.test(m.slug))?.[1] || '' }));
  } catch { return []; }
}

export function modelChoices(engine) {
  if (engine === 'claude') return CLAUDE.map(([id, label, hint]) => ({ id, label, hint }));
  if (engine === 'codex') return codexModels();
  return [];
}
