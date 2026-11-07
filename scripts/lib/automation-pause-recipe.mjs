// S2.37: second registered completion checker. Proves, from the INSTALLED release in a private sandbox, the S2.35 behavior that kept all
// automation switched off for 2.5 days: an interrupted scheduled sweep never pauses other automatic work, and an interrupted delivery is never replayed.
import {collectInstalledEvidence,inspectInstalledEvidence} from './plan-progress-recipe.mjs';
export const AUTOMATION_PAUSE_RECIPE='termfleet-automation-pause-v1';
export const AUTOMATION_PAUSE_SCOPE='An interrupted scheduled sweep never pauses other automatic work, and an interrupted delivery is never replayed (part of S2.35)';
export const AUTOMATION_PAUSE_CHECKS=5;
export const AUTOMATION_PAUSE_POLICY=Object.freeze({version:1,recipe:AUTOMATION_PAUSE_RECIPE,scope:AUTOMATION_PAUSE_SCOPE,parent:'S2.35',
  required:['committed-source-test-config-dependency-closure','canonical-release-admission','fresh-installed-cli-private-copy-observation'],ownerAcceptance:false});
export const AUTOMATION_PAUSE_ENTRIES=Object.freeze(['scripts/lib/automation-pause-scenario.mjs','scripts/lib/automation-pause-recipe.mjs']);
export const collectAutomationPause=taskId=>collectInstalledEvidence({recipe:AUTOMATION_PAUSE_RECIPE,scenario:'scripts/lib/automation-pause-scenario.mjs',checks:AUTOMATION_PAUSE_CHECKS,taskId,entries:AUTOMATION_PAUSE_ENTRIES});
export const inspectAutomationPause=receipt=>inspectInstalledEvidence(receipt,AUTOMATION_PAUSE_RECIPE,AUTOMATION_PAUSE_ENTRIES);
