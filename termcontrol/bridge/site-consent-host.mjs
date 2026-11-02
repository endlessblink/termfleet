import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';

export const SITE_CONSENT = Object.freeze({ server: 'in-control-browser-brave', tool: 'browser_request_site_access',
  host: 'reddit.com', reason: 'Request owner consent for read-only reddit.com access; do not read any page.' });
const granular = Object.freeze({ mcp_elicitations: true, rules: false, sandbox_approval: false,
  skill_approval: false, request_permissions: false });
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const validId = x => (typeof x === 'string' && x.length > 0 && x.length <= 200) || Number.isSafeInteger(x);
const result = (status, code) => ({ status, body: { ok: status === 200, code } });
const toml = value => object(value)
  ? `{${Object.entries(value).map(([key, child]) => `${JSON.stringify(key)}=${toml(child)}`).join(',')}}`
  : Array.isArray(value) ? `[${value.map(toml).join(',')}]` : JSON.stringify(value);

/** Names-only by default; optional private transport input must never be logged. */
export function discoverSiteConsentServers({ codexPath = 'codex', execFileImpl = execFile, cwd, includeTransports = false } = {}) {
  return new Promise((resolve, reject) => {
    execFileImpl(codexPath, ['mcp', 'list', '--json'], { cwd, encoding: 'utf8', timeout: 15_000, maxBuffer: 2 * 1024 * 1024 }, (error, stdout) => {
      if (error) { reject(new Error('Cannot read the MCP server inventory.')); return; }
      try {
        const servers = JSON.parse(stdout);
        if (!Array.isArray(servers) || !servers.some(x => x.name === SITE_CONSENT.server && x.enabled === true))
          throw new Error('Missing enabled site-consent server.');
        const names = [...new Set(servers.map(x => x.name))]; siteConsentConfig(names);
        if (!includeTransports) { resolve(names); return; }
        const serverTransports = {};
        for (const server of servers) {
          const transport = server.transport;
          if (!object(transport)) throw new Error('Transport missing.');
          if (typeof transport.command === 'string' && transport.command.length > 0 && !transport.url) {
            serverTransports[server.name] = { command: transport.command };
            for (const key of ['args', 'env', 'env_vars', 'cwd']) if (transport[key] != null) serverTransports[server.name][key] = transport[key];
          } else if (typeof transport.url === 'string' && transport.url.length > 0 && !transport.command) {
            if (server.name === SITE_CONSENT.server && transport.http_headers_helper === '<redacted>')
              throw new Error('Selected transport requires an unavailable private header helper.');
            serverTransports[server.name] = { url: transport.url };
            for (const key of ['bearer_token_env_var', 'http_headers', 'env_http_headers', 'http_headers_helper', 'oauth_resource', 'scopes'])
              if (transport[key] != null) serverTransports[server.name][key] = transport[key];
          } else throw new Error('Invalid transport.');
        }
        // Private runtime input only. Never put transports in status, logs or evidence.
        resolve({ serverNames: names, serverTransports });
      } catch { reject(new Error('Invalid MCP server inventory; site-consent remains disabled.')); }
    });
  });
}

/** Process/thread-local restrictions only. Does not mutate user or bot config. */
export function siteConsentConfig(serverNames, serverTransports = {}) {
  if (!Array.isArray(serverNames) || !serverNames.includes(SITE_CONSENT.server)
    || !serverNames.every(x => typeof x === 'string' && /^[a-zA-Z0-9_-]+$/.test(x)))
    throw new TypeError('Provide the complete MCP server inventory including the selected server.');
  const config = { 'features.tool_call_mcp_elicitation': false, web_search: 'disabled' };
  for (const feature of ['shell_tool', 'view_image', 'js_repl', 'code_mode', 'multi_agent', 'multi_agent_v2',
    'apply_patch_freeform', 'apps', 'plugins', 'tool_search', 'hooks', 'unified_exec', 'unified_exec_tty',
    'browser_use', 'browser_use_full_cdp_access', 'browser_use_external', 'computer_use', 'image_generation']) config[`features.${feature}`] = false;
  for (const server of new Set(serverNames)) {
    if (server === SITE_CONSENT.server) {
      config[`mcp_servers.${server}.enabled`] = true;
      for (const [key, value] of Object.entries(serverTransports[server] || {})) config[`mcp_servers.${server}.${key}`] = value;
    } else config[`mcp_servers.${server}`] = serverTransports[server]?.url
      ? { enabled: false, url: 'http://127.0.0.1:9/mcp' } : { enabled: false, command: '/bin/false' };
  }
  const prefix = `mcp_servers.${SITE_CONSENT.server}`;
  config[`${prefix}.enabled_tools`] = [SITE_CONSENT.tool];
  config[`${prefix}.default_tools_approval_mode`] = 'prompt';
  config[`${prefix}.tools.${SITE_CONSENT.tool}.approval_mode`] = 'prompt';
  return { approvalPolicy: { granular: { ...granular } }, approvalsReviewer: 'user', sandbox: 'read-only', config };
}

/** CLI configuration must contain no real selected transport or credentials. */
export function siteConsentStartupConfig(serverNames, serverTransports = {}) {
  const policy = siteConsentConfig(serverNames, serverTransports), prefix = `mcp_servers.${SITE_CONSENT.server}`;
  for (const key of Object.keys(serverTransports[SITE_CONSENT.server] || {})) delete policy.config[`${prefix}.${key}`];
  policy.config[`${prefix}.enabled`] = false;
  if (serverTransports[SITE_CONSENT.server]?.url) policy.config[`${prefix}.url`] = 'http://127.0.0.1:9/mcp';
  else { policy.config[`${prefix}.command`] = '/bin/false'; policy.config[`${prefix}.args`] = []; }
  return policy;
}

/** One private stdio host, one fresh root thread, one possible site request.
 * No model/provider work is performed by construction; start() is explicit.
 * Only the owning HTTP adapter may call answer() after genuine owner input.
 * Host approval is not native/kernel access and never opens or reads a page.
 */
export class SiteConsentHost {
  #options; #child; #pendingRpc = new Map(); #nextId = 0; #buffer = '';
  #thread; #turn; #item; #entry; #started = false; #closed = false;
  #phase = 'idle'; #seen = new Set(); #accepted = false; #timeout;
  #stage = 'idle'; #failure = null;
  #turnStartSubmitted = false; #toolCompletionStatus = null;
  constructor(options) {
    const { ownerId, botId, origin, authenticate, beforeTurn, cwd, ttlMs = 15 * 60_000 } = options || {};
    if (![ownerId, botId, origin, cwd].every(x => typeof x === 'string' && x.length > 0)
      || new URL(origin).origin !== origin || typeof authenticate !== 'function' || typeof beforeTurn !== 'function' || !isAbsolute(cwd)
      || !Number.isFinite(ttlMs) || ttlMs < 1 || ttlMs > 30 * 60_000) throw new TypeError('Exact owner, origin, cwd, authenticator and request-admission callback required.');
    this.#options = { spawnImpl: spawn, codexPath: 'codex', now: Date.now, onCard: () => {}, onStatus: () => {},
      ...options, ttlMs, policy: siteConsentConfig(options.serverNames, options.serverTransports) };
  }
  status() { return { phase: this.#phase, started: this.#started, closed: this.#closed,
    threadId: this.#thread || null, turnId: this.#turn || null, pending: Boolean(this.#entry),
    hostAllowed: this.#accepted, nativeAccessGranted: false, pageReads: 0,
    preparationStage: this.#stage, failure: this.#failure, turnStartSubmitted: this.#turnStartSubmitted,
    toolCompletionStatus: this.#toolCompletionStatus }; }
  #fail(code, rpcCode = null) {
    if (!this.#failure) this.#failure = { stage: this.#stage, code,
      ...(Number.isSafeInteger(rpcCode) ? { rpcCode } : {}) };
  }
  #state(phase) { this.#phase = phase; try { this.#options.onStatus(this.status()); } catch { /* observer cannot authorize */ } }
  #send(message) {
    if (!this.#child || this.#closed) return Promise.reject(new Error('Host connection closed.'));
    return new Promise((resolve, reject) => {
      try { this.#child.stdin.write(`${JSON.stringify(message)}\n`, error => error ? reject(error) : resolve()); }
      catch (error) { reject(error); }
    });
  }
  #request(method, params) {
    const id = `site-consent-${++this.#nextId}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.#pendingRpc.delete(id); this.#fail('rpc-timeout'); reject(new Error('Host initialization timed out.')); this.close(); }, 60_000);
      timer.unref?.(); this.#pendingRpc.set(id, { resolve, reject, timer });
      void this.#send({ id, method, params }).catch(error => { clearTimeout(timer); this.#pendingRpc.delete(id); reject(error); });
    });
  }
  async start() {
    if (this.#started || this.#closed) throw new Error('One site-consent start only; never retry.');
    this.#started = true; this.#state('starting');
    const { policy, spawnImpl, codexPath, cwd } = this.#options;
    const startupPolicy = siteConsentStartupConfig(this.#options.serverNames, this.#options.serverTransports);
    const args = ['app-server', '--listen', 'stdio://', '-c', 'approval_policy={granular={mcp_elicitations=true,rules=false,sandbox_approval=false,skill_approval=false,request_permissions=false}}',
      '-c', 'approvals_reviewer="user"', '-c', 'sandbox_mode="read-only"',
      ...Object.entries(startupPolicy.config).flatMap(([key, value]) => ['-c', `${key}=${toml(value)}`])];
    try {
      this.#stage = 'spawn';
      this.#child = spawnImpl(codexPath, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], shell: false });
      this.#child.stdout.on('data', data => this.#receiveBytes(data));
      this.#child.stdout.on('error', () => this.close());
      this.#child.stdin.on?.('error', () => this.close());
      // Never forward stderr: it can include environment/authentication details.
      this.#child.stderr.on('data', () => {});
      this.#child.on('error', () => { this.#fail('process-error'); this.close(); });
      this.#child.on('exit', () => { if (!this.#closed) this.#fail('process-exited'); this.close(); });
      this.#stage = 'initialize';
      await this.#request('initialize', { clientInfo: { name: 'termfleet-site-consent', version: '1.0.0' }, capabilities: { experimentalApi: true, explicitGatewayOauth: true } });
      await this.#send({ method: 'initialized', params: {} });
      this.#stage = 'thread-start';
      const started = await this.#request('thread/start', { ...policy, cwd, ephemeral: true,
        baseInstructions: 'You perform exactly one owner-requested site-consent request. Never read, inspect, navigate, type, execute commands, use other tools or grant native access.',
        developerInstructions: `Call only ${SITE_CONSENT.server}/${SITE_CONSENT.tool} with ${JSON.stringify({ host: SITE_CONSENT.host, reason: SITE_CONSENT.reason })}. Do not retry. Stop after the tool returns. Never use shell or other tools.` });
      this.#stage = 'effective-policy';
      if (started.approvalsReviewer !== 'user' || !object(started.approvalPolicy?.granular)
        || Object.entries(granular).some(([key, value]) => started.approvalPolicy.granular[key] !== value)
        || started.sandbox?.type !== 'readOnly' || started.sandbox.networkAccess !== false
        || typeof started.thread?.id !== 'string' || started.thread.id.length === 0) {
        this.#fail('effective-policy-mismatch'); throw new Error('Host effective policy differs from the approved isolated policy.');
      }
      this.#thread = started.thread.id;
      this.#stage = 'request-admission';
      await this.#options.beforeTurn({ threadId: this.#thread });
      if (this.#closed) throw new Error('Host connection closed before request admission.');
      this.#stage = 'turn-start';
      this.#turnStartSubmitted = true;
      const turn = await this.#request('turn/start', { threadId: this.#thread,
        input: [{ type: 'text', text: `Request site consent once using ${SITE_CONSENT.tool} with ${JSON.stringify({ host: SITE_CONSENT.host, reason: SITE_CONSENT.reason })}. Wait for the real owner button. Do not read a page.` }] });
      if (typeof turn.turn?.id !== 'string' || turn.turn.id.length === 0 || (this.#turn && this.#turn !== turn.turn.id)) throw new Error('Unexpected host turn.');
      this.#turn = turn.turn.id;
      this.#stage = 'host-request';
      if (!this.#entry && !this.#closed) {
        this.#state('waiting-for-host-request');
        this.#timeout = setTimeout(() => this.close(), 120_000); this.#timeout.unref?.();
      }
      return this.status();
    } catch (error) { this.#fail('preparation-failed'); this.close(); throw error; }
  }
  #receiveBytes(data) {
    if (this.#closed) return;
    this.#buffer += data.toString();
    if (Buffer.byteLength(this.#buffer) > 1024 * 1024) { this.close(); return; }
    let end;
    while ((end = this.#buffer.indexOf('\n')) >= 0) {
      const line = this.#buffer.slice(0, end); this.#buffer = this.#buffer.slice(end + 1);
      if (!line.trim()) continue;
      try { this.#receive(JSON.parse(line)); } catch { this.close(); return; }
      if (this.#closed) return;
    }
  }
  #context(params) { return params?.threadId === this.#thread && params?.turnId === this.#turn; }
  #receive(message) {
    if (this.#closed) return;
    if (Object.hasOwn(message, 'id') && !message.method) {
      const rpc = this.#pendingRpc.get(message.id); if (!rpc) { this.close(); return; }
      this.#pendingRpc.delete(message.id); clearTimeout(rpc.timer);
      if (message.error) { this.#fail('rpc-error', message.error.code); rpc.reject(new Error('Host RPC failed.')); }
      else rpc.resolve(message.result);
      return;
    }
    const p = message.params;
    if (message.method === 'turn/started' && p?.threadId === this.#thread) {
      if (this.#turn && this.#turn !== p.turn?.id) { this.close(); return; }
      this.#turn = p.turn?.id; return;
    }
    if (message.method === 'turn/completed' && p?.threadId === this.#thread) { this.close(); return; }
    if (message.method === 'item/started' && this.#context(p)) {
      const item = p.item;
      if (['commandExecution', 'fileChange', 'webSearch', 'dynamicToolCall'].includes(item?.type)) { this.close(); return; }
      if (item?.type !== 'mcpToolCall') return;
      if (this.#item || this.#accepted || item.status !== 'inProgress' || item.server !== SITE_CONSENT.server
        || item.tool !== SITE_CONSENT.tool || typeof item.id !== 'string' || !object(item.arguments)
        || Object.keys(item.arguments).length !== 2 || item.arguments.host !== SITE_CONSENT.host
        || item.arguments.reason !== SITE_CONSENT.reason) { this.close(); return; }
      this.#item = item; return;
    }
    if (message.method === 'item/completed' && this.#context(p) && p.item?.id === this.#item?.id) {
      this.#toolCompletionStatus = ['completed', 'failed'].includes(p.item.status) ? p.item.status : 'unknown';
      if (!this.#accepted) this.#fail('tool-completed-without-owner-answer');
      this.#state(this.#accepted ? 'host-request-completed' : 'host-request-without-owner-answer'); this.close(); return;
    }
    if (message.method !== 'item/tool/requestUserInput') {
      // No other server-origin request can be answered by this bridge.
      if (Object.hasOwn(message, 'id')) this.close();
      return;
    }
    const item = this.#item, question = p?.questions?.[0];
    if (!this.#context(p) || !item || this.#entry || this.#accepted || !validId(message.id)
      || this.#seen.has(JSON.stringify(message.id)) || p.itemId !== item.id || p.isBlocking !== true
      || p.autoResolutionMs != null || p.questions?.length !== 1
      || question.id !== `mcp_tool_call_approval_${item.id}` || question.isSecret === true || question.isOther === true
      || !Array.isArray(question.options) || !question.options.some(x => x.label === 'Allow')
      || !question.options.some(x => x.label === 'Cancel')) { this.close(); return; }
    this.#seen.add(JSON.stringify(message.id));
    const requestId = randomUUID(), binding = createHash('sha256').update(JSON.stringify([
      this.#options.botId, this.#thread, this.#turn, item.id, item.server, item.tool, item.arguments, message.id, requestId,
    ])).digest('hex');
    const card = Object.freeze({ requestId, binding, botId: this.#options.botId, tool: SITE_CONSENT.tool,
      action: 'Request site consent for reddit.com', target: SITE_CONSENT.host,
      expiresAt: this.#options.now() + this.#options.ttlMs,
      note: 'Allow this host request once. This is not native browser approval and grants no page access.' });
    this.#entry = { card, rpcId: message.id, questionId: question.id }; clearTimeout(this.#timeout);
    this.#timeout = setTimeout(() => { void this.#settle(false); }, this.#options.ttlMs); this.#timeout.unref?.();
    this.#state('waiting-for-owner');
    try { Promise.resolve(this.#options.onCard(card)).catch(() => this.close()); } catch { this.close(); }
  }
  #isOwner(req) { try { return this.#options.authenticate(req)?.id === this.#options.ownerId; } catch { return false; } }
  #expire() { if (this.#entry && this.#options.now() >= this.#entry.card.expiresAt) void this.#settle(false); }
  cards(req) {
    if (!this.#isOwner(req)) return result(401, 'owner-auth-required');
    if (req.method !== 'GET') return result(405, 'get-required');
    this.#expire(); return { status: 200, body: { ok: true, cards: this.#entry ? [this.#entry.card] : [] } };
  }
  async #settle(allow) {
    const entry = this.#entry; if (!entry) return false;
    this.#entry = null; clearTimeout(this.#timeout); this.#accepted = allow;
    // Consume synchronously before I/O. Uncertain writes must never be retried.
    try {
      await this.#send({ id: entry.rpcId, result: { answers: { [entry.questionId]: { answers: [allow ? 'Allow' : 'Cancel'] } } } });
      this.#state(allow ? 'host-allowed-once' : 'host-denied');
      if (allow) { this.#timeout = setTimeout(() => this.close(), 30_000); this.#timeout.unref?.(); }
      if (!allow) this.close(); return true;
    } catch { this.close(); return false; }
  }
  async answer(req, body) {
    if (!this.#isOwner(req)) return result(401, 'owner-auth-required');
    if (req.method !== 'POST') return result(405, 'post-required');
    if (req.headers?.origin !== this.#options.origin) return result(403, 'same-origin-required');
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type'] || '')) return result(415, 'json-required');
    if (!object(body) || Object.keys(body).length !== 3 || !['requestId', 'binding', 'choice'].every(key => Object.hasOwn(body, key))
      || !['allow', 'deny'].includes(body.choice)) return result(400, 'explicit-button-required');
    this.#expire();
    if (this.#closed || !this.#entry || body.requestId !== this.#entry.card.requestId || body.binding !== this.#entry.card.binding)
      return result(409, 'request-no-longer-current');
    return await this.#settle(body.choice === 'allow') ? result(200, 'host-answer-sent') : result(502, 'host-answer-uncertain');
  }
  close() {
    if (this.#closed) return;
    // Process termination revokes pending requests; never synthesize an Allow.
    this.#closed = true; this.#entry = null; clearTimeout(this.#timeout);
    for (const rpc of this.#pendingRpc.values()) { clearTimeout(rpc.timer); rpc.reject(new Error('Host connection closed.')); }
    this.#pendingRpc.clear();
    try { this.#child?.stdin.end(); this.#child?.kill('SIGTERM'); } catch { /* already disconnected */ }
    if (!['host-request-completed', 'host-request-without-owner-answer', 'host-denied'].includes(this.#phase)) this.#state('closed');
  }
}
