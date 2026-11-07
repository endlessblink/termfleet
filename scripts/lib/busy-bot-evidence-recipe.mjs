// S2.37: sixth registered completion checker (S2.24). Proves from the INSTALLED release, in a private sandbox, that a busy bot's finished-helper result is judged
// on narrow evidence questions (deliveries and refusals since the owner message), not on the newest 100 rows of every kind.
import {collectInstalledEvidence,inspectInstalledEvidence} from './plan-progress-recipe.mjs';
export const BUSY_BOT_RECIPE='termfleet-busy-bot-evidence-v1';
export const BUSY_BOT_SCOPE='A busy bot whose newest 100 evidence rows are all tool successes still gets a full answer about waiting deliveries and refused tools, so its finished-helper result is not held for ever (part of S2.24)';
export const BUSY_BOT_CHECKS=5;
export const BUSY_BOT_POLICY=Object.freeze({version:1,recipe:BUSY_BOT_RECIPE,scope:BUSY_BOT_SCOPE,parent:'S2.24',
  required:['committed-source-test-config-dependency-closure','canonical-release-admission','fresh-installed-cli-private-copy-observation'],ownerAcceptance:false});
export const BUSY_BOT_ENTRIES=Object.freeze(['scripts/lib/busy-bot-evidence-scenario.mjs','scripts/lib/busy-bot-evidence-recipe.mjs']);
export const collectBusyBot=taskId=>collectInstalledEvidence({recipe:BUSY_BOT_RECIPE,scenario:'scripts/lib/busy-bot-evidence-scenario.mjs',checks:BUSY_BOT_CHECKS,taskId,entries:BUSY_BOT_ENTRIES});
export const inspectBusyBot=receipt=>inspectInstalledEvidence(receipt,BUSY_BOT_RECIPE,BUSY_BOT_ENTRIES);
