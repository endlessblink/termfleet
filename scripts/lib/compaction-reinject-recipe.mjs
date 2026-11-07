// S2.37: fifth registered completion checker (S2.40). Proves from the INSTALLED release, in a private sandbox, that after a compaction the open items
// assigned to this terminal come back from the durable record, not from the agent's own summary.
import {collectInstalledEvidence,inspectInstalledEvidence} from './plan-progress-recipe.mjs';
export const COMPACTION_REINJECT_RECIPE='termfleet-compaction-reinject-v1';
export const COMPACTION_REINJECT_SCOPE='After a Claude compaction the items assigned to this terminal and still open come back verbatim from the durable record, never from the agent summary (part of S2.40)';
export const COMPACTION_REINJECT_CHECKS=5;
export const COMPACTION_REINJECT_POLICY=Object.freeze({version:1,recipe:COMPACTION_REINJECT_RECIPE,scope:COMPACTION_REINJECT_SCOPE,parent:'S2.40',
  required:['committed-source-test-config-dependency-closure','canonical-release-admission','fresh-installed-cli-private-copy-observation'],ownerAcceptance:false});
export const COMPACTION_REINJECT_ENTRIES=Object.freeze(['scripts/lib/compaction-reinject-scenario.mjs','scripts/lib/compaction-reinject-recipe.mjs']);
export const collectCompactionReinject=taskId=>collectInstalledEvidence({recipe:COMPACTION_REINJECT_RECIPE,scenario:'scripts/lib/compaction-reinject-scenario.mjs',checks:COMPACTION_REINJECT_CHECKS,taskId,entries:COMPACTION_REINJECT_ENTRIES});
export const inspectCompactionReinject=receipt=>inspectInstalledEvidence(receipt,COMPACTION_REINJECT_RECIPE,COMPACTION_REINJECT_ENTRIES);
