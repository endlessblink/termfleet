// S2.37: third registered completion checker. Proves, from the INSTALLED release in a private sandbox, the S2.25 behavior: a bridge killed after the
// finished row is saved and before the wake still wakes the follower once after restart, and never twice.
import {collectInstalledEvidence,inspectInstalledEvidence} from './plan-progress-recipe.mjs';
export const RESTART_WAKE_RECIPE='termfleet-restart-wake-v1';
export const RESTART_WAKE_SCOPE='A bridge killed after saving a finished row and before waking the follower still wakes it once after restart, never twice (part of S2.25)';
export const RESTART_WAKE_CHECKS=5;
export const RESTART_WAKE_POLICY=Object.freeze({version:1,recipe:RESTART_WAKE_RECIPE,scope:RESTART_WAKE_SCOPE,parent:'S2.25',
  required:['committed-source-test-config-dependency-closure','canonical-release-admission','fresh-installed-cli-private-copy-observation'],ownerAcceptance:false});
export const RESTART_WAKE_ENTRIES=Object.freeze(['scripts/lib/restart-wake-scenario.mjs','scripts/lib/restart-wake-recipe.mjs']);
export const collectRestartWake=taskId=>collectInstalledEvidence({recipe:RESTART_WAKE_RECIPE,scenario:'scripts/lib/restart-wake-scenario.mjs',checks:RESTART_WAKE_CHECKS,taskId,entries:RESTART_WAKE_ENTRIES});
export const inspectRestartWake=receipt=>inspectInstalledEvidence(receipt,RESTART_WAKE_RECIPE,RESTART_WAKE_ENTRIES);
