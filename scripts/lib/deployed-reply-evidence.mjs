// A read-only observation of one existing delivered reply, never a provider trial.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

export const DEPLOYED_REPLY_PRODUCER = 'termcontrol-deployed-reply-integrity-v1';
const sha = value => createHash('sha256').update(value).digest('hex');
const requireThat = (condition, gap) => { if (!condition) throw Error(gap); };
const fullHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const runtimeSourceDigest = sources => sha(sources.join('\n'));

function evidence(reference) {
  requireThat(path.isAbsolute(reference?.path || '') && fullHash(reference.sha256), 'exact evidence reference is missing');
  const bytes = fs.readFileSync(reference.path);
  requireThat(sha(bytes) === reference.sha256, 'evidence bytes changed');
  return JSON.parse(bytes);
}

/** Compare every archived source blob with the immutable release, in one Git batch. */
export function inspectDeployedRelease({ repo, revision, releaseDir }) {
  requireThat(path.isAbsolute(repo || '') && path.isAbsolute(releaseDir || '') && /^[a-f0-9]{40,64}$/.test(revision || ''), 'exact release identity is missing');
  const git = args => execFileSync('git', ['-C', repo, ...args], { maxBuffer: 256 * 1024 * 1024 });
  const infoBytes = fs.readFileSync(path.join(releaseDir, 'release-info.json'));
  requireThat(JSON.parse(infoBytes).commit === revision, 'deployed release revision differs');
  const rows = git(['ls-tree', '-r', '-z', revision, '--', 'scripts', 'shared', 'termcontrol', 'package.json', 'package-lock.json']).toString().split('\0').filter(Boolean).map(row => {
    const match = /^(\d+) (blob) ([a-f0-9]+)\t(.+)$/.exec(row);
    requireThat(match, 'release archive contains an unsupported entry');
    return { mode: match[1], object: match[3], name: match[4] };
  });
  requireThat(rows.some(row => row.name === 'termcontrol/app/index.html') && rows.some(row => row.name === 'termcontrol/bridge/server.mjs'), 'release archive is incomplete');
  const batch = execFileSync('git', ['-C', repo, 'cat-file', '--batch'], { input: rows.map(row => row.object).join('\n') + '\n', maxBuffer: 256 * 1024 * 1024 });
  let cursor = 0;
  const files = [];
  for (const row of rows) {
    const end = batch.indexOf(10, cursor), header = batch.subarray(cursor, end).toString().split(' '), size = Number(header[2]);
    requireThat(end >= cursor && header[0] === row.object && header[1] === 'blob' && Number.isSafeInteger(size), 'release source object is unreadable');
    const original = batch.subarray(end + 1, end + 1 + size); cursor = end + size + 2;
    const file = path.join(releaseDir, row.name), stat = fs.lstatSync(file);
    const actual = row.mode === '120000' ? Buffer.from(fs.readlinkSync(file)) : fs.readFileSync(file);
    requireThat(row.mode === '120000' ? stat.isSymbolicLink() : stat.isFile() && !stat.isSymbolicLink() && !(stat.mode & 0o222), 'release source is mutable or replaced');
    requireThat(actual.equals(original), 'release source differs from the exact commit');
    files.push({ path: row.name, mode: row.mode, sha256: sha(actual) });
  }
  requireThat(!(fs.statSync(path.join(releaseDir, 'release-info.json')).mode & 0o222), 'release metadata is mutable');
  const server = fs.readFileSync(path.join(releaseDir, 'termcontrol/bridge/server.mjs'), 'utf8');
  const closure = /source_sha256:\s*createHash\('sha256'\)\.update\(\[([\s\S]*?)\]\.map\(name => fs\.readFileSync/.exec(server);
  requireThat(closure, 'runtime source digest schema is unavailable');
  const names = [...closure[1].matchAll(/'([.A-Za-z0-9_/-]+)'/g)].map(match => match[1]);
  requireThat(names.length && closure[1].replace(/'([.A-Za-z0-9_/-]+)'/g, '').replace(/[\s,]/g, '') === '', 'runtime source closure is unsupported');
  for (const name of names) requireThat(files.some(row => row.path === path.relative(releaseDir, path.resolve(releaseDir, 'termcontrol/bridge', name))), 'runtime source is outside the archived release');
  return { version: 1, kind: 'termcontrol-release-artifact', revision, releaseDir,
    releaseInfoSha256: sha(infoBytes), filesSha256: sha(JSON.stringify(files)),
    runtimeSourceSha256: runtimeSourceDigest(names.map(name => fs.readFileSync(path.resolve(releaseDir, 'termcontrol/bridge', name), 'utf8'))),
    indexSha256: sha(fs.readFileSync(path.join(releaseDir, 'termcontrol/app/index.html'))),
    replyModuleSha256: sha(fs.readFileSync(path.join(releaseDir, 'termcontrol/app/reply-content.mjs'))) };
}

export function validateReplyScope({ requestId, spec, view, items }) {
  requireThat(view?.bot?.id === spec.botId && view.bot.generationId === spec.generationId, 'bot generation changed');
  const requests = items?.filter(item => item.id === requestId) || [];
  requireThat(requests.length === 1 && requests[0].source === `bot:${spec.botId}` && requests[0].msgId === spec.ownerMessageId && sha(requests[0].words || '') === spec.requestWordsSha256, 'canonical owner request binding differs');
  const rows = view.messages || [], owners = rows.filter(row => row.id === spec.ownerMessageId), replies = rows.filter(row => row.id === spec.replyId);
  requireThat(owners.length === 1 && owners[0].role === 'operator' && sha(owners[0].text || '') === spec.ownerTextSha256, 'original owner message differs');
  requireThat(replies.length === 1 && replies[0].role === 'bot' && !replies[0].side && !replies[0].progress && sha(replies[0].text || '') === spec.replyTextSha256, 'exact delivered reply differs');
  const ownerIndex = rows.indexOf(owners[0]), replyIndex = rows.indexOf(replies[0]);
  requireThat(ownerIndex < replyIndex && !rows.slice(ownerIndex + 1, replyIndex).some(row => row.role === 'operator'), 'reply is not in the exact owner message interval');
  return { owner: owners[0], reply: replies[0] };
}

export function validateBrowserIdentity({ version, args, privateContexts, contextId }) {
  requireThat(/HeadlessChrome\//.test(`${version?.product || ''} ${version?.userAgent || ''}`) && args?.some(arg => /^--headless(?:=|$)/.test(arg)), 'a verified headless browser is required');
  requireThat(contextId && privateContexts?.includes(contextId), 'an explicitly supplied private browser context is required');
  return true;
}

export function deployedReplyInputs(context) {
  requireThat(/^R-\d+$/.test(context?.requestId || '') && context.sessionId && context.behavior?.contract === DEPLOYED_REPLY_PRODUCER, 'unsupported delivered behavior contract');
  const spec = evidence(context.behavior.evidence), artifact = evidence(context.artifact), environment = evidence(context.environment);
  requireThat(spec.contract === DEPLOYED_REPLY_PRODUCER && artifact.kind === 'termcontrol-release-artifact' && environment.kind === 'termcontrol-deployed-environment', 'unsupported delivered evidence schema');
  requireThat(artifact.revision === context.revision && environment.id === context.environment.id && environment.service === 'termcontrol.service', 'deployed evidence identity differs');
  const origin = new URL(environment.origin);
  requireThat(['http:', 'https:'].includes(origin.protocol) && !origin.username && !origin.password && origin.href === origin.origin + '/', 'an exact authenticated service origin is required');
  requireThat(spec.botId && spec.generationId && spec.ownerMessageId && spec.replyId && ['ownerTextSha256', 'requestWordsSha256', 'replyTextSha256'].every(key => fullHash(spec[key])), 'exact request and reply digests are required');
  return { spec, artifact, environment, origin: origin.origin };
}

/** context must already be authenticated; no credentials or storage files are read. */
export async function collectDeployedReply({ context: browserContext, repair, identity, readServicePid = deployedServicePid }) {
  validateBrowserIdentity(identity);
  const { spec, artifact, environment, origin } = deployedReplyInputs(repair);
  const actualArtifact = inspectDeployedRelease({ repo: repair.repo, revision: repair.revision, releaseDir: artifact.releaseDir });
  requireThat(JSON.stringify(actualArtifact) === JSON.stringify(artifact), 'immutable release artifact changed');
  const runtimeRoute = '/api/action-evidence?bot_id=' + encodeURIComponent(spec.botId) + '&request_id=' + repair.requestId;
  requireThat(browserContext.serviceWorkers().length === 0, 'a private context without active service workers is required');
  const page = await browserContext.newPage(), observations = [], blocked = [];
  const suppressedObservationPosts = { '/api/usage': 0, '/api/presence': 0 };
  let rejectObservation, refusal, result, activeClick, routeFailure;
  const pendingRoutes = new Set();
  let routeObservation;
  const denied = new Promise((_, reject) => { rejectObservation = reject; });
  const click = async locator => {
    if (refusal) throw refusal;
    const action = locator.click();
    activeClick = action;
    try { await action; if (refusal) throw refusal; }
    finally { if (activeClick === action) activeClick = null; }
  };
  try {
    // Attach both rejection handlers before observation starts. Closing the page
    // cancels pending browser work; the race also consumes its later rejection.
    result = await Promise.race([denied, Promise.resolve().then(async () => {
    const network = await browserContext.newCDPSession(page);
    try { await network.send('Network.enable'); await network.send('Network.setBypassServiceWorker', { bypass: true }); } finally { await network.detach(); }
    routeObservation = route => {
      // Context routing survives this target closing. Other broker pages retain
      // their own routing policy and are never covered by this observation.
      if (route.request().frame().page() !== page) return route.fallback();
      const work = (async () => {
      const request = route.request(), url = new URL(request.url());
      // Real clicks emit usage; opening a visible page emits presence, which
      // would suppress phone notifications. Fulfill only these exact routes
      // locally: this proof establishes neither telemetry nor presence delivery.
      if (url.origin === origin && request.method() === 'POST' && Object.hasOwn(suppressedObservationPosts, url.pathname) && !url.search) {
        suppressedObservationPosts[url.pathname]++;
        return route.fulfill({status:204,body:''});
      }
      if (url.origin !== origin || !['GET', 'HEAD'].includes(request.method())) {
        blocked.push(`${request.method()} ${url.origin === origin ? 'same-origin' : 'cross-origin'} ${url.pathname}`);
        refusal ||= new Error('the observation attempted a non-read-only or cross-origin operation: ' + blocked[0]);
        rejectObservation(refusal);
        return route.abort();
      }
      // Preserve unread state while observing the real chat.
      if (url.pathname === '/api/bot' && url.searchParams.has('read')) { url.searchParams.delete('read'); return route.continue({ url: url.href }); }
      return route.continue();
      })();
      pendingRoutes.add(work);
      work.then(() => pendingRoutes.delete(work), error => { routeFailure ||= error; pendingRoutes.delete(work); });
      return work;
    };
    await browserContext.route('**/*', routeObservation);
    // Page-scoped fetch uses this exact off-record context's session without reading cookies.
    const auth = await page.goto(origin + runtimeRoute, { waitUntil: 'domcontentloaded' });
    requireThat(auth && auth.ok() && !page.url().includes('/login'), 'authenticated deployed surface is unavailable');
    const read = async route => {
      const response = await page.evaluate(async url => { const r = await fetch(url, { redirect: 'error', cache: 'no-store' }); return { ok: r.ok, status: r.status, body: Array.from(new Uint8Array(await r.arrayBuffer())) }; }, origin + route);
      requireThat(response.ok && response.status !== 401, 'authenticated deployed surface is unavailable');
      return Buffer.from(response.body);
    };
    const getJson = async route => JSON.parse(await read(route));
    const runtime = (await getJson(runtimeRoute)).runtime;
    requireThat(runtime?.source_sha256 === artifact.runtimeSourceSha256 && Number(runtime.pid) === readServicePid(), 'the running service does not match the immutable release');
    const getScope = async () => validateReplyScope({ requestId: repair.requestId, spec,
      view: await getJson('/api/bot?id=' + encodeURIComponent(spec.botId)),
      items: (await getJson('/api/requirements?closed=1&dashboard=1&source=' + encodeURIComponent('bot:' + spec.botId))).items });
    const { reply } = await getScope();
    requireThat(sha(await read('/')) === artifact.indexSha256 && sha(await read('/app/reply-content.mjs')) === artifact.replyModuleSha256, 'deployed browser assets differ');
    // Load the exact parser independently from the verified release, not the displayed DOM.
    const { replyParts } = await import('node:url').then(({ pathToFileURL }) => import(pathToFileURL(path.join(artifact.releaseDir, 'termcontrol/app/reply-content.mjs')).href));
    const fences = replyParts(reply.text).filter(part => part.code).map(part => part.content);
    requireThat(fences.length > 0, 'the existing reply has no full literal payload to verify');
    await page.addInitScript(() => {
      localStorage.setItem('termcontrol-fleet-tab', 'bots');
      window.__deliveredCopies = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.__deliveredCopies.push(text); } }, configurable: true });
    });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1050 });
      await page.goto(origin + '/#bot:' + encodeURIComponent(spec.botId), { waitUntil: 'domcontentloaded' });
      for (const connection of ['initial', 'reload', 'reconnect']) {
        if (connection === 'reload') await page.reload({ waitUntil: 'domcontentloaded' });
        if (connection === 'reconnect') {
          const cdp = await browserContext.newCDPSession(page);
          try { await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
            await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); } finally { await cdp.detach(); }
          await page.reload({ waitUntil: 'domcontentloaded' });
        }
        const row = page.locator('[data-mid=' + JSON.stringify(spec.replyId) + ']');
        await row.waitFor({ timeout: 15000 }); requireThat(await row.count() === 1, 'delivered row is duplicated');
        requireThat(await row.locator('[data-copy-text]').getAttribute('data-copy-text') === reply.text, 'delivered original text was altered');
        const rendered = await row.locator('.bubble pre').allTextContents();
        requireThat(rendered.length === fences.length && rendered.every((text, index) => text === fences[index]), 'full rendered literal payload differs');
        const menu = row.locator('.message-menu'); if (await menu.getAttribute('open') === null) await click(menu.locator(':scope > summary'));
        await click(row.locator('.copy-message:not([data-copy-source])'));
        const copied = await page.evaluate(() => window.__deliveredCopies.at(-1));
        requireThat(copied === reply.text, 'the actual copy action changed the original reply');
        observations.push({ width, connection, textSha256: sha(reply.text), copySha256: sha(copied), fencesSha256: sha(JSON.stringify(rendered)) });
      }
    }
    await getScope();
    const after = (await getJson(runtimeRoute)).runtime;
    requireThat(after.pid === runtime.pid && after.loaded_at === runtime.loaded_at && after.source_sha256 === runtime.source_sha256, 'service changed during delivery observation');
    requireThat(blocked.length === 0, 'the observation attempted a non-read-only or cross-origin operation: ' + [...new Set(blocked)].join(', '));
    return { version: 1, stage: 'delivered-e2e', producer: DEPLOYED_REPLY_PRODUCER,
      requestId: repair.requestId, sessionId: repair.sessionId, revision: repair.revision,
      artifactSha256: repair.artifact.sha256, environmentId: repair.environment.id, environmentSha256: repair.environment.sha256,
      botId: spec.botId, generationId: spec.generationId, ownerMessageId: spec.ownerMessageId, replyId: spec.replyId,
      runtimeSourceSha256: runtime.source_sha256, runtimePid: runtime.pid, observedAt: new Date().toISOString(),
      observationTelemetry: { disposition:'suppressed-locally',delivered:false,provesPresenceOrNotificationBehavior:false,
        routes:Object.entries(suppressedObservationPosts).map(([path,requests])=>({method:'POST',path,requests})) }, observations };
    })]);
  } finally {
    let cleanupDeadline;
    try {
      await Promise.race([(async () => {
        let dispatchError;
        if (activeClick) {
          // A browser task barrier lets the already-dispatched click finish its
          // sibling listeners without depending on locator action settlement.
          // A wedged page must still reach close, which cancels browser work.
          let dispatchDeadline;
          try { await Promise.race([page.evaluate(() => new Promise(resolve => setTimeout(resolve, 0))),
            new Promise((_, reject) => { dispatchDeadline = setTimeout(() => reject(Error('click dispatch drainage timed out')), 250); })]); }
          catch (error) { dispatchError = error; }
          finally { clearTimeout(dispatchDeadline); }
        }
        // Closing cancels outstanding clicks. Keep context interception through
        // target closure and sibling keepalive drainage; never wait on a click
        // before initiating the close that may be needed to settle it.
        await page.close();
        if (activeClick) await activeClick.catch(() => {});
        if (dispatchError) throw dispatchError;
        while (pendingRoutes.size) await Promise.allSettled([...pendingRoutes]);
        if (routeFailure) throw Error('route drainage failed: ' + routeFailure.message);
        if (routeObservation) await browserContext.unroute('**/*', routeObservation);
      })(), new Promise((_, reject) => {
        cleanupDeadline = setTimeout(() => reject(Error('cleanup timed out; target closure and route drainage are unconfirmed')), 1500);
      })]);
    } catch (error) {
      // The cleanup promise remains rejection-handled by the race. If it has not
      // finished, retain containment rather than exposing the broker context.
      throw Error('deployed observation cleanup failed: ' + error.message);
    } finally { clearTimeout(cleanupDeadline); }
  }
  // A request routed during cleanup must invalidate even an already-built receipt.
  if (refusal) throw refusal;
  return result;
}

function deployedServicePid() {
  const pid = Number(execFileSync('systemctl', ['--user', 'show', 'termcontrol.service', '--property=MainPID', '--value'], { encoding: 'utf8', timeout: 5000 }));
  requireThat(Number.isSafeInteger(pid) && pid > 0, 'the deployed service identity is unavailable'); return pid;
}

/** Only an explicitly supplied, already authenticated private CDP context is eligible. */
export async function withPrivateHeadlessBroker({ repo, endpoint, contextId }, observe) {
  requireThat(endpoint && contextId, 'authentication gap: an authorized private headless browser broker is required');
  const url = new URL(endpoint);
  requireThat(url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname) && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash, 'private headless broker must be an explicit local endpoint');
  // Hook copies have no node_modules; resolve the existing dependency from the exact checkout.
  const { chromium } = createRequire(path.join(repo, 'package.json'))('playwright');
  const browser = await chromium.connectOverCDP(endpoint);
  let targetId, cdp;
  const cleanup = async () => {
    if (targetId && cdp) await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
    await browser.close();
  };
  const terminate = () => {
    const exit = () => process.exit(143);
    const timer = setTimeout(exit, 500);
    cleanup().finally(() => { clearTimeout(timer); exit(); });
  };
  process.once('SIGTERM', terminate);
  try {
    cdp = await browser.newBrowserCDPSession();
    const version = await cdp.send('Browser.getVersion'), command = await cdp.send('Browser.getBrowserCommandLine'), contexts = await cdp.send('Target.getBrowserContexts');
    const identity = { version, args: command.arguments, privateContexts: contexts.browserContextIds, contextId };
    validateBrowserIdentity(identity);
    // Existing incognito contexts are mapped to Playwright's default context on CDP attach.
    // Create the target through CDP so no page is ever opened in the default profile.
    ({ targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId: contextId }));
    requireThat((await cdp.send('Target.getTargetInfo', { targetId })).targetInfo.browserContextId === contextId, 'the authorized private target changed');
    let selected, page;
    for (let attempt = 0; attempt < 100 && !page; attempt++) {
      for (const candidate of browser.contexts()) for (const existing of candidate.pages()) {
        const session = await candidate.newCDPSession(existing);
        try { if ((await session.send('Target.getTargetInfo')).targetInfo.targetId === targetId) { selected = candidate; page = existing; } } finally { await session.detach(); }
      }
      if (!page) await new Promise(resolve => setTimeout(resolve, 20));
    }
    requireThat(page, 'authentication gap: the authorized private context is unavailable');
    const scoped = { newPage: async () => page, newCDPSession: selected.newCDPSession.bind(selected), serviceWorkers: selected.serviceWorkers.bind(selected),
      route: selected.route.bind(selected), unroute: selected.unroute.bind(selected) };
    return await observe({ context: scoped, identity });
  } finally {
    // connectOverCDP's browser process close closes transport only; preserve the broker.
    process.removeListener('SIGTERM', terminate);
    await cleanup();
  }
}

export async function collectFromHeadlessBroker(repair, env = process.env) {
  return withPrivateHeadlessBroker({ repo: repair.repo, endpoint: env.TERMFLEET_RELIABILITY_HEADLESS_CDP, contextId: env.TERMFLEET_RELIABILITY_PRIVATE_CONTEXT },
    ({ context, identity }) => collectDeployedReply({ context, repair, identity }));
}
