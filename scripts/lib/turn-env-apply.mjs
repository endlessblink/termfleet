// Imported first by every bot command, so this turn's values are in place before anything else reads the environment (S2.95).
import { applyTurnEnv } from './turn-env.mjs';

applyTurnEnv(process.env);
