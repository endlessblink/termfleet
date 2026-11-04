import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const producer = 'termcontrol-deployed-reply-integrity-v1';
const collector = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../collect-deployed-reply.mjs');
export const DEPLOYED_REPLY_TIMEOUT_MS = 10000;
export function verifyDeployedReply({ receipt, context, deadline }, { run = spawnSync } = {}) {
  if (receipt?.producer !== producer || context?.behavior?.contract !== producer || !context?.repo || !fs.existsSync(collector)) return false;
  const timeout = Math.min(DEPLOYED_REPLY_TIMEOUT_MS, deadline === undefined ? DEPLOYED_REPLY_TIMEOUT_MS : Math.floor(deadline - Date.now()));
  if (!Number.isFinite(timeout) || timeout < 1) return false;
  // No receipt, signature, health result or supplied passed flag substitutes for a fresh observation.
  const result = run(process.execPath, [collector], { input: JSON.stringify(context), encoding: 'utf8', timeout, maxBuffer: 1024 * 1024 });
  if (result.status !== 0 || result.error || result.signal) return false;
  try {
    const fresh = JSON.parse(result.stdout);
    return fresh.version === 1 && fresh.stage === 'delivered-e2e' && fresh.producer === producer &&
      ['requestId', 'sessionId', 'revision', 'artifactSha256', 'environmentId', 'environmentSha256', 'botId', 'generationId', 'ownerMessageId', 'replyId'].every(key => fresh[key] === receipt[key]) &&
      fresh.observations?.length === 6;
  } catch { return false; }
}
export const defaultDeployedReplyProducers = Object.freeze({ [producer]: verifyDeployedReply });
