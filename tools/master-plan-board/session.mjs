// A child Codex process may inherit its launching Claude session's marker.
// One identity must govern claims, notes and the git floor; never accept all markers.
export const currentSession = (env = process.env) => env.MASTER_PLAN_SESSION || env.CODEX_THREAD_ID || env.CLAUDE_CODE_SESSION_ID || null;
