// These are capability findings, not a feature switch or caller attestation.
// Codex exec0.164.0's ignore-user-config leaves project/system/cloud layers;
// mcp_servers={} deep-merges and cannot establish an empty effective catalog.
// Source: OpenAI codex rust-v0.164.0 exec/src/lib.rs and config/src/loader/mod.rs.
// Installed Claude help documents safe-mode customization shutdown while login
// auth remains unchanged. Admin policy and trusted host executables remain
// trusted; capability findings never grant owner authority.
import fs from 'node:fs';
import path from 'node:path';
export function restrictedCliConfinement(provider) {
  if (provider === 'claude') return Object.freeze({ supported: true, provider,
    profile: 'advisory-tools-none-v1', executionAuthorized: false });
  return Object.freeze({ supported: false, provider,
    reason: provider === 'codex' ? 'restricted_codex_all_mcp_isolation_unavailable'
      : 'restricted_cli_hook_plugin_isolation_unverified' });
}

export function restrictedAdvisoryCommand(bot, text, bins = {}) {
  assertRestrictedCliConfinement(bot.provider);
  if (bot.provider !== 'claude') throw new Error('restricted_advisory_profile_unavailable');
  return { bin: bins.claude || 'claude', args: ['--safe-mode', '--restricted', '--setting-sources', '',
    '--settings', '{"disableAllHooks":true}', '--disable-slash-commands',
    '-p', '--output-format', 'stream-json', '--verbose', '--tools', '',
    '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--permission-mode', 'dontAsk',
    '--session-id', bot.sessions.claude.id, text] };
}

export function assertRestrictedCliConfinement(provider) {
  const verdict = restrictedCliConfinement(provider);
  if (!verdict.supported) throw new Error(verdict.reason);
  return verdict;
}

// Installed Claude --help documents restricted file confinement, safe-mode
// customization shutdown, strict MCP replacement and automatic prompt denial.
// No shell, test runner, network, delegation or code-execution tool is exposed.
export function restrictedFileContinuationConfinement(provider) {
  if (provider !== 'claude') return Object.freeze({ supported: false, provider,
    reason: 'restricted_file_continuation_provider_unavailable' });
  return Object.freeze({ supported: true, provider, profile: 'continuation-file-tools-v1',
    executionAuthorized: false, tools: Object.freeze(['Read', 'Glob', 'Grep', 'Edit', 'Write']) });
}

/** Host-only descriptor. Checkout must come from freshly validated owner scope;
 * sessionId must identify a newly claimed durable attempt. This grants nothing.
 * The process runner MUST honor the returned cwd and stdin.
 */
export function restrictedFileContinuationCommand(bot, text, work, bins = {}) {
  const verdict = restrictedFileContinuationConfinement(bot?.provider);
  if (!verdict.supported) throw new Error(verdict.reason);
  const fail = () => { throw new Error('restricted_file_continuation_binding_invalid'); };
  if (!work || ![Object.prototype, null].includes(Object.getPrototypeOf(work))
    || Object.keys(work).length !== 2 || Object.keys(work).some(key => !['checkout', 'sessionId'].includes(key))
    || typeof work.checkout !== 'string' || work.checkout.length > 4096 || /[\x00-\x1f\x7f]/.test(work.checkout)
    || !path.isAbsolute(work.checkout) || path.resolve(work.checkout) !== work.checkout || work.checkout === path.parse(work.checkout).root
    || typeof work.sessionId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(work.sessionId)
    || work.sessionId.toLowerCase() === bot.sessions?.claude?.id?.toLowerCase()
    || typeof text !== 'string' || !text.trim()) fail();
  try {
    if (fs.realpathSync(work.checkout) !== work.checkout || !fs.statSync(work.checkout).isDirectory()) fail();
  } catch { fail(); }
  return { bin: bins.claude || 'claude', cwd: work.checkout, stdin: text,
    args: ['--safe-mode', '--restricted', '--setting-sources', '',
      '--settings', '{"disableAllHooks":true}', '--disable-slash-commands', '--no-chrome',
      '-p', '--output-format', 'stream-json', '--verbose', '--tools', verdict.tools.join(','),
      '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
      '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
      '--no-session-persistence', '--session-id', work.sessionId,
      ...(bot.model ? ['--model', bot.model] : [])] };
}
