// Model names and Codex reasoning levels come from the installed CLI's catalogue
// or its explicit user configuration. Never infer model names from task prose.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const validName = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._/\-\[\]]{0,127}$/i.test(value);
const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return ''; throw error; } };
function installedRun(command, args, options) {
  // Like a shell PATH lookup, skip broken links instead of letting an unrelated
  // alias loop hide a later executable. Never substitute a model/provider.
  const env = options.env || process.env;
  for (const directory of (env.PATH || '').split(path.delimiter)) {
    if (!directory) continue;
    try {
      const file = fs.realpathSync(path.join(directory, command));
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return spawnSync(file, args, options);
    } catch { /* next PATH entry */ }
  }
  return { status: null, stdout: '', error: new Error(`${command} is unavailable on PATH`) };
}
// Read only root scalar choices; do not expose or carry the rest of config.toml.
export function configuredCodexChoice(text) {
  const choice = {};
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) break;
    const match = /^\s*(model|model_reasoning_effort)\s*=\s*("(?:[^"\\]|\\.)*"|'[^']*')\s*(?:#.*)?$/.exec(line);
    if (!match) continue;
    choice[match[1] === 'model' ? 'model' : 'effort'] = match[2][0] === '"' ? JSON.parse(match[2]) : match[2].slice(1, -1);
  }
  return choice;
}

export function codexCatalogue({ env = process.env, home = os.homedir(), run = installedRun, now = Date.now() } = {}) {
  const root = env.CODEX_HOME || path.join(home, '.codex');
  const configured = configuredCodexChoice(read(path.join(root, 'config.toml')));
  let cache;
  try { cache = JSON.parse(read(path.join(root, 'models_cache.json')) || 'null'); } catch { throw Error('Codex model catalogue is unreadable. Refresh the installed Codex model list before starting a helper.'); }
  const result = run('codex', ['--version'], { env, encoding: 'utf8', timeout: 5000, maxBuffer: 16384 });
  const version = result.status === 0 ? /codex-cli\s+(\S+)/.exec(result.stdout)?.[1] : null;
  if (!version) throw Error('Cannot read the installed Codex version; check that codex is available on PATH.');
  // A concurrently running older CLI may write this shared account catalogue.
  // Freshness, not version equality, decides whether its server-provided names
  // remain usable. No request to a model is made to discover these choices.
  const age = now - Date.parse(cache?.fetched_at);
  const current = Number.isFinite(age) && age >= -300000 && age <= 86400000;
  const models = current && Array.isArray(cache.models) ? cache.models.filter(m => validName(m.slug) && m.visibility !== 'hide').map(m => ({
    model: m.slug, effort: m.default_reasoning_level,
    efforts: (m.supported_reasoning_levels || []).map(level => level.effort).filter(validName), priority: Number(m.priority) || 0,
  })).sort((a, b) => a.priority - b.priority || a.model.localeCompare(b.model)) : [];
  if (validName(configured.model) && validName(configured.effort) && !models.some(m => m.model === configured.model))
    models.push({ ...configured, efforts: [configured.effort], priority: Infinity });
  if (!models.length) throw Error(`Codex model catalogue is missing or stale (24-hour limit; installed ${version}). Open the installed Codex model picker to refresh it, or configure model and model_reasoning_effort explicitly.`);
  return { models, configured, version, catalogueVersion: cache?.client_version || null };
}

const AGY_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

export function chooseHelperModel(provider, options, { required = false, catalogue = codexCatalogue, run = installedRun } = {}) {
  for (const key of ['model', 'effort']) if (options[key] !== undefined && (typeof options[key] !== 'string' || !options[key].trim()))
    throw Error(`--${key} needs a value; nothing was started.`);
  if (!['codex', 'claude', 'agy'].includes(provider)) {
    if (options.model !== undefined || options.effort !== undefined) throw Error(`Model and effort selection is not supported for ${provider}.`);
    return {};
  }
  if (required && (typeof options.model !== 'string' || !options.model.trim() || typeof options.effort !== 'string' || !options.effort.trim()))
    throw Error('Agent and bot starts require explicit --model and --effort, with --why explaining the choice. Nothing was started.');
  let model = typeof options.model === 'string' ? options.model.trim() : undefined;
  let effort = typeof options.effort === 'string' ? options.effort.trim() : undefined;
  if (provider === 'codex') {
    const { models, configured } = catalogue();
    model ??= configured.model || models[0].model;
    const selected = models.find(item => item.model === model);
    if (!selected) throw Error(`Unknown Codex model '${model}'. Available models: ${models.map(item => item.model).join(', ')}.`);
    effort ??= model === configured.model && configured.effort ? configured.effort : selected.effort;
    if (!selected.efforts.includes(effort)) throw Error(`Unknown effort '${effort}' for Codex model '${model}'. Available efforts: ${selected.efforts.join(', ')}.`);
  } else if (provider === 'agy') {
    model ??= 'gemini-2.5-pro'; effort ??= 'medium';
    if (!AGY_EFFORTS.includes(effort)) throw Error(`AGY effort '${effort}' is unavailable. Choices: ${AGY_EFFORTS.join(', ')}.`);
    if (!validName(model)) throw Error('AGY --model must be a valid model name.');
  } else {
    // One human default, documented in --help; agents must always choose.
    model ??= 'sonnet'; effort ??= 'medium';
    const help = run('claude', ['--help'], { encoding: 'utf8', timeout: 5000, maxBuffer: 262144 });
    const option = /--effort\b([\s\S]*?)(?=\n\s+--|$)/.exec(help.stdout || '')?.[1];
    const levels = help.status === 0 ? /\(([^)]+)\)/.exec(option || '')?.[1]?.split(',').map(value => value.trim()) : null;
    if (!levels?.includes(effort)) throw Error(`Claude effort '${effort}' is unavailable. Installed choices: ${levels?.join(', ') || 'unavailable; check claude --help'}.`);
    if (!validName(model)) throw Error('Claude --model must be a model alias or full model name.');
  }
  return { model, effort };
}

export function confirmModelChoice(request, reply) {
  if (reply.ok !== true || !request.model) return reply;
  if (reply.model === request.model && reply.effort === request.effort) return reply;
  return { ...reply, ok: false, reason: `The launcher did not confirm model '${request.model}' and effort '${request.effort}'. Helper ${reply.childPaneId || 'identity unknown'} may have opened; check and close it before retrying. Update the native launcher; no default-model retry was made.` };
}

export function modelChoicesForPanes(panes, records) {
  return panes.map(pane => {
    const matches = records.filter(row => row.state === 'started' && row.paneId === pane.id && row.provider === pane.provider);
    const row = matches.length === 1 ? matches[0] : null;
    return { ...pane, model: row?.model || null, effort: row?.effort || null, modelChoiceConfirmed: row?.modelChoiceConfirmed === true };
  });
}
