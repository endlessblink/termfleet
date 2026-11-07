// S2.37: fourth registered completion checker (S2.39). Proves from the INSTALLED release, in a private sandbox, that a follow reserved before an ask sends input
// is inert until the receiver's own record proves delivery.
import {collectInstalledEvidence,inspectInstalledEvidence} from './plan-progress-recipe.mjs';
export const FOLLOW_RESERVATION_RECIPE='termfleet-follow-reservation-v1';
export const FOLLOW_RESERVATION_SCOPE='A follow reserved before an ask sends input stays inactive until the receiver record proves delivery, so a killed sender neither loses the wake nor causes a false finished row (part of S2.39)';
export const FOLLOW_RESERVATION_CHECKS=5;
export const FOLLOW_RESERVATION_POLICY=Object.freeze({version:1,recipe:FOLLOW_RESERVATION_RECIPE,scope:FOLLOW_RESERVATION_SCOPE,parent:'S2.39',
  required:['committed-source-test-config-dependency-closure','canonical-release-admission','fresh-installed-cli-private-copy-observation'],ownerAcceptance:false});
export const FOLLOW_RESERVATION_ENTRIES=Object.freeze(['scripts/lib/follow-reservation-scenario.mjs','scripts/lib/follow-reservation-recipe.mjs']);
export const collectFollowReservation=taskId=>collectInstalledEvidence({recipe:FOLLOW_RESERVATION_RECIPE,scenario:'scripts/lib/follow-reservation-scenario.mjs',checks:FOLLOW_RESERVATION_CHECKS,taskId,entries:FOLLOW_RESERVATION_ENTRIES});
export const inspectFollowReservation=receipt=>inspectInstalledEvidence(receipt,FOLLOW_RESERVATION_RECIPE,FOLLOW_RESERVATION_ENTRIES);
