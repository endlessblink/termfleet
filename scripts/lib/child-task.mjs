// Child task framing: preserve exact input separately from its transport pointer.
import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, statSync, writeFileSync, writeSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { HELPER_TASK_PREFIX } from "../../termcontrol/bridge/requirements.mjs";
const INLINE_TASK_LIMIT = 1_500;
const THIN_HANDOFF_CHARS = 1500;
/** A file missing more than this many expected parts is a briefing, not a handoff. */
const HANDOVER_MAX_GAPS = 3;
/** What a successor needs to not lose context; a missing one is warned about, not fatal. */
const HANDOFF_PARTS = [
  ["original request", /request|asked|said|words/i],
  ["done / evidence", /done|evidence|verified|result/i],
  ["files touched", /files?|uncommitted|commit/i],
  ["decisions / rejected approaches", /decision|rejected|decided|why/i],
  ["next steps", /next step|open|todo|remaining/i],
  ["first command", /first command|start with|run first/i],
];

/** The one plain sentence the card shows as a stashed brief's Goal. */
function briefGoal(text, options) {
  const clean = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 160) : "");
  const explicit = clean(options.goal);
  if (explicit) return explicit;
  const heading = /^#\s+(.+)$/m.exec(text);
  if (heading) return clean(heading[1]);
  return clean(options.title);
}

/** The existing private child-task store, shared by team start and child transport. */
export function stageChildTask(text, root) {
  const dir = join(root, "child-tasks");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `${HELPER_TASK_PREFIX}${randomUUID()}.md`);
  writeFileSync(file, text, { mode: 0o600 });
  return file;
}

export function resolveTask(options, { root, fail, usage }) {
  const given = ["task", "task-file", "dropoff"].filter((key) => options[key] !== undefined);
  if (given.length !== 1) fail(`give exactly one of --task, --task-file, --dropoff\n${usage}`);
  const stash = (text, label, staged = null) => {
    // Long text never rides on a command line: the child reads it from a private file. A file already staged in that store is used
    // as it is (its exact path is what a receipt names: the send door's closed-card continue).
    const file = staged || stageChildTask(text, root);
    // A bare "Read <file>" pointer names no work, so the card had nothing to show as the
    // helper's Goal and fell back to the agent's own guess (report 2026-10-14). The goal
    // rides in front of the pointer, where the opening-request reader finds it.
    const goal = briefGoal(text, options);
    if (!goal) {
      writeSync(2, 'termfleet-child: warning: no --goal and no "# heading" in the brief, so the card will show no Goal. Pass --goal "<one plain sentence>".\n');
    }
    const pointer = `Read ${file} and carry out the instructions in it.`;
    return { fullTask: text, task: goal ? `Goal: ${goal}\nFull instructions: ${pointer}` : pointer, title: label };
  };
  if (options.dropoff !== undefined) {
    const file = resolve(options.dropoff);
    if (!existsSync(file) || !statSync(file).isFile()) fail(`--dropoff file not found: ${file}`);
    // A thin handoff is how successors lose context (TF-069 request 5): refuse an
    // obviously empty one, and say which expected parts are missing from the rest.
    const text = readFileSync(file, "utf8");
    const gaps = HANDOFF_PARTS.filter(([, pattern]) => !pattern.test(text)).map(([name]) => name);
    if (text.trim().length < THIN_HANDOFF_CHARS && options["allow-thin"] !== true) {
      fail(
        `--dropoff ${file} is only ${text.trim().length} characters; a successor starts with nothing but this file. ` +
          `Write the full handoff (original request in the user's words, corrections, done + evidence, files touched, ` +
          `decisions, rejected approaches, open problems, next steps, first command) or pass --allow-thin.`,
        2,
      );
    }
    if (gaps.length > 0) {
      writeSync(2, `termfleet-child: warning: handoff has no section for: ${gaps.join(", ")}\n`);
    }
    // Only a real handoff of THIS instance replaces its card. A briefing for a helper
    // that merely arrived through --dropoff must never end the instance that asked.
    const handover = gaps.length <= HANDOVER_MAX_GAPS;
    if (!handover) {
      writeSync(2,
        "termfleet-child: this file does not read like a handoff of your own work, so it starts a HELPER and your own card stays. " +
          "For a helper use --task-file; use --dropoff only to hand your own work to a fresh instance.\n",
      );
    }
    return {
      task: handover
        ? `Read ${file}. It is a handoff from the previous instance: continue exactly where it left off. ` +
          `First confirm what you understood: quote Noam's newest messages (the last section of the file) and the first next step in full, and say which ONE thing you will do first. ` +
          `Do that first step before any side investigation; a failing test or odd finding on the way is a sub-step of it, never a replacement for it.`
        : `Read ${file} and carry out the instructions in it.`,
      title: handover ? `Continue from ${basename(file)}` : `Helper: ${basename(file)}`,
      handover,
      file,
    };
  }
  if (options["task-file"] !== undefined) {
    const file = resolve(options["task-file"]);
    if (!existsSync(file) || !statSync(file).isFile()) fail(`--task-file not found: ${file}`);
    const fullTask = readFileSync(file, "utf8"), text = fullTask.trim();
    if (!text) fail("--task-file is empty");
    // A plain terminal opened from the phone runs its file as the command itself (--as-command): a "Read <file>" pointer
    // is prose to an agent but "Goal: command not found" to a shell (found 13 Dec 2026 on the phone's Terminal launch).
    if (options.provider === "shell" && options["as-command"] === true) return { task: text, fullTask, title: options.title ?? text.split("\n")[0].slice(0, 80) };
    const store = join(root, "child-tasks");
    const staged = dirname(file) === store && basename(file).startsWith(HELPER_TASK_PREFIX) && !lstatSync(file).isSymbolicLink() ? file : null;
    return { ...stash(text, options.title ?? text.split("\n")[0].slice(0, 80), staged), fullTask };
  }
  const text = options.task.trim();
  if (!text) fail("--task is empty");
  return text.length > INLINE_TASK_LIMIT
    ? { ...stash(text, options.title ?? text.slice(0, 80)), fullTask: options.task }
    : { task: text, fullTask: options.task, title: options.title };
}
