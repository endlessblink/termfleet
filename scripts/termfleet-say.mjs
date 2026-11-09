#!/usr/bin/env node
// Save complete progress for the exact live conversation (TF-150).
// A saved receipt confirms durable publication data, never that Noam saw it.
//
//   termfleet-say "<a short answer in plain words>"
import './lib/turn-env-apply.mjs'; // S2.95: this turn's values, before anything reads the environment
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {progressTarget, saveProgress} from '../termcontrol/bridge/progress-publication.mjs';

export async function publishProgress(args, {env = process.env, panes, store = saveProgress} = {}) {
  const text = args.join(' ').trim();
  if (!text) throw Error('Say something: termfleet-say "<text>"');
  if (!env.CODEX_THREAD_ID && !env.CODEX_SESSION_ID && !env.CLAUDE_SESSION_ID) throw Error('No verified conversation identity; nothing saved.');
  const live = panes ?? await (await import('../termcontrol/bridge/orchestrate.mjs')).fleetPanes();
  return store(progressTarget(env, live), text);
}

const startedAsCommand = (() => {
  try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
})();
if (startedAsCommand) {
  try {
    const receipt = await publishProgress(process.argv.slice(2));
    process.stdout.write(`${JSON.stringify({...receipt, display:'unconfirmed'})}\n`);
  } catch (error) {
    process.stderr.write(`Progress not confirmed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
