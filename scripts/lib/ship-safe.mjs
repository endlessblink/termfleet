/** Runs named steps in order and stops at the first one that does not return 0. Steps are functions returning an exit code. */
export function runSteps(steps) {
  for (const [name, run] of steps) {
    const code = run();
    if (code !== 0) return { ok: false, failedAt: name, code };
  }
  return { ok: true };
}
