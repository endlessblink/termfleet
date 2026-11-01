import { currentUser } from '../bridge/auth.mjs';
import { crossSiteWrite } from '../bridge/guard.mjs';
import { createTrialChatHandler } from '../trial-chat/gateway.mjs';
import { TrialSwitch } from './switch.mjs';
import { TrialRuntime } from './runtime.mjs';
import { legacyAdapter } from './legacy.mjs';
import { historyBoundary } from './history.mjs';
import { prepareFreshTrial } from './refresh.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { TRIAL_BOT_ID } from './switch.mjs';

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(value));
}
export function createTrialIntegration({ mayStart, botId = TRIAL_BOT_ID, botName, title, directory, bots, routines, helperClosed, runtime = new TrialRuntime(directory, botId), assetsDirectory, ownerWordsFile = join(dirname(bots.dir), 'owner-words.jsonl') }) {
  let control;
  const history = historyBoundary({ botId, directory, botDirectory: bots.folder(botId), ledgerFile: join(bots.reqDir(), 'ledger.jsonl'), ownerWordsFile });
  const fresh = existsSync(join(directory, 'runtime.json')) && !!JSON.parse(readFileSync(join(directory, 'runtime.json'), 'utf8')).historySnapshot;
  const old = legacyAdapter({ botId, ...(botName ? { botName } : {}), bots, routines, helperClosed, history, blocksOld: () => control.blocksOld(), transactionDirectory: join(directory, 'transfers'), historyRequired: () => !fresh && ['off', 'preparing'].includes(control.read().mode) });
  const selectedRuntime = () => {
    const selected = control.read().recordDirectory || directory;
    if (runtime.runner && runtime.directory !== selected) throw Error('The running trial does not match its saved record. Return needs recovery.');
    runtime.directory = selected;
    return runtime;
  };
  control = new TrialSwitch({ botId, ...(mayStart ? { mayStart } : {}), directory, adapter: { ...old,
    ...(fresh ? { prepareTransfer: progress => prepareFreshTrial({ botId, ...(botName ? { botName: botName.replace(/_dev$/, '') } : {}), directory, botDirectory: bots.folder(botId), ledgerFile: join(bots.reqDir(), 'ledger.jsonl'), ownerWordsFile, progress }) } : {}),
    verifyNew: () => ['preparing', 'archived'].includes(control.read().mode) ? selectedRuntime().start() : selectedRuntime().verify(),
    stopNew: () => selectedRuntime().stop(), reconcileNew: () => selectedRuntime().close(),
  } });
  let serial = Promise.resolve(), handler, handlerRunner;
  const offlineScreen = createTrialChatHandler({ runner: { owner: { conversation: 'not-provisioned' } }, assetsDirectory, ...(title ? { title } : {}) });
  const serialize = action => { const result = serial.catch(() => {}).then(action); serial = result; return result; };
  return {
    control, runtime,
    async resume() {
      if (control.read().mode !== 'on') return;
      selectedRuntime();
      const state = await old.inspectOld();
      if (!state.active && state.archived && state.refuses && !state.busy && !state.queued && !state.helpers.length) await runtime.start();
    },
    close: () => serialize(async () => { const selected = selectedRuntime(); try { await selected.stop(); } finally { await selected.close(); } }),
    async handle(req, res, url) {
      if (!(url.pathname === '/app/trial' || url.pathname.startsWith('/app/trial/') || url.pathname.startsWith('/api/trial-chat/'))) return false;
      if (!currentUser(req, { readOnly: true })) { json(res, 401, { error: 'Sign in required' }); return true; }
      if (crossSiteWrite(req)) { json(res, 403, { error: 'Same-site request required' }); return true; }
      const action = async () => {
        try {
          if (url.pathname === '/api/trial-chat/switch') {
            let command = 'status';
            if (req.method === 'POST') {
              let body = ''; for await (const part of req) { body += part; if (Buffer.byteLength(body) > 1024) throw Error('Too large'); }
              command = JSON.parse(body).action;
              if (!['on', 'off'].includes(command)) throw Error('Invalid switch');
            } else if (req.method !== 'GET') { json(res, 405, {}); return; }
            if (command === 'on') {
              const readiness = await control.readiness();
              if (!readiness.canStart && !readiness.enabled) { json(res, 409, { ...readiness, error: readiness.reasons.join(' ') }); return; }
            }
            if (command !== 'status') await control.command(command);
            json(res, 200, await control.readiness()); return;
          }
          if (!runtime.runner) {
            if (url.pathname === '/app/trial' || url.pathname.startsWith('/app/trial/')) { await offlineScreen(req, res, url); return; }
            json(res, 503, { error: 'Trial is off; no new messages accepted', source: 'record-core/1', enabled: false }); return;
          }
          if (handlerRunner !== runtime.runner) { handlerRunner = runtime.runner; handler = createTrialChatHandler({ runner: runtime.runner, allowMessages: () => control.allowMessages(), assetsDirectory, ...(title ? { title } : {}) }); }
          await handler(req, res, url);
        } catch (error) {
          const readiness = await control.readiness().catch(() => ({}));
          json(res, 409, { ...readiness, error: [error.message, ...(readiness.reasons || [])].filter(Boolean).join(' ') || (readiness.mode === 'off'
            ? 'Trial could not start. The old chat is unchanged. Try checking again.'
            : 'Trial change refused. The saved chat or its running work could not be confirmed. Choose Back to the old chat to recover; if it still refuses, ask for help. Nothing will be repeated automatically.') });
        }
      };
      // A switch cannot overtake an accepted multipart write. Provider work is
      // asynchronous and Stop observes only this runtime's own direct children.
      if (url.pathname === '/api/trial-chat/switch' && req.method === 'GET') await action();
      else await serialize(action);
      return true;
    },
  };
}
