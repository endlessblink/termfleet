#!/usr/bin/env node
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Cookie is supplied by the signed-in caller, never read from auth storage. */
export async function trialSwitchCommand(args, { env = process.env, fetchRequest = fetch } = {}) {
  const [action, address = env.TC_TRIAL_GATEWAY_URL] = args;
  if (!['on', 'off', 'status'].includes(action) || !address || args.length > 2) throw Error('Usage: node termcontrol/trial-control/cli.mjs on|off|status <gateway URL>');
  const url = new URL(address);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)))) throw Error('Use the HTTPS gateway origin or a private loopback HTTP origin');
  if (!env.TC_TRIAL_COOKIE) throw Error('A signed-in gateway cookie must be supplied as TC_TRIAL_COOKIE');
  const response = await fetchRequest(new URL('/api/trial-chat/switch', url), {
    method: action === 'status' ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(120000),
    headers: { cookie: env.TC_TRIAL_COOKIE, origin: url.origin, 'content-type': 'application/json' },
    ...(action === 'status' ? {} : { body: JSON.stringify({ action }) }),
  });
  if (!response.ok) throw Error(`Trial switch not confirmed (HTTP ${response.status}); inspect status before retrying`);
  const result = await response.json();
  // Never reflect arbitrary response fields such as private settings or secrets.
  return { bot: result.bot, mode: result.mode, enabled: result.enabled, changedAt: result.changedAt, source: result.source, requiresRecovery: result.requiresRecovery };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  trialSwitchCommand(process.argv.slice(2)).then(result => process.stdout.write(`${JSON.stringify(result)}\n`), error => {
    // Network exceptions may contain private headers/URLs in their causes.
    const allowed = /^(Usage:|Use the HTTPS|A signed-in|Trial switch not confirmed)/;
    process.stderr.write(`${allowed.test(error.message) ? error.message : 'Trial switch not confirmed; inspect status before retrying'}\n`);
    process.exitCode = 1;
  });
}
