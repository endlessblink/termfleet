import type { MasterPlanTask } from "./masterPlanTasks";

export type BoardColumnId = "waiting" | "todo" | "working" | "review" | "done";
export type TaskAreaId = "bots" | "term" | "agents" | "design" | "rel";
export type TaskKindId = "bug" | "feature" | "screen" | "research" | "cleanup" | "question";
export type TaskOwnerId = "Cl" | "Cx" | "Ag" | "N";

export const PROJECT_BOARD_PINS_KEY = "termfleet.projectBoard.pins.v1";
export const PROJECT_BOARD_SELECTED_KEY = "termfleet.projectBoard.selected.v1";

export const AREA_META: Record<TaskAreaId, { label: string; colorVar: string }> = {
  bots: { label: "בוטים וטלפון", colorVar: "var(--a-bots)" },
  term: { label: "מסופים ומפה", colorVar: "var(--a-term)" },
  agents: { label: "סוכנים במקביל", colorVar: "var(--a-agents)" },
  design: { label: "עיצוב", colorVar: "var(--a-design)" },
  rel: { label: "שחרורים", colorVar: "var(--a-rel)" },
};

export const KIND_META: Record<TaskKindId, { label: string }> = {
  bug: { label: "תקלה" },
  feature: { label: "יכולת חדשה" },
  screen: { label: "מסך" },
  research: { label: "מחקר" },
  cleanup: { label: "ניקוי" },
  question: { label: "שאלה אליך" },
};

export const OWNER_META: Record<TaskOwnerId, { label: string; badge: string }> = {
  Cl: { label: "Claude", badge: "Cl" },
  Cx: { label: "Codex", badge: "Cx" },
  Ag: { label: "Antigravity", badge: "Ag" },
  N: { label: "נועם", badge: "נ" },
};

export function projectNameFromRoot(root: string): string {
  const parts = root.split("/").filter(Boolean);
  return parts[parts.length - 1] || root;
}

/**
 * Git worktrees, temp directories, and timestamped test/recovery fixtures
 * (e.g. `.worktrees/`, `.dev-tmp/`, `/tmp/`, `termfleet-parent-flow-2026...`,
 * `termfleet-recovery-live-...`, `*-wt`) must never appear as real projects.
 */
export function isWorktreeProjectPath(root: string): boolean {
  if (/(^|\/)(\.worktrees|\.dev-tmp|tmp)(\/|$)/i.test(root)) return true;
  const name = projectNameFromRoot(root);
  if (/^termfleet-(?:parent-flow|recovery-live)-/i.test(name)) return true;
  if (/-wt$/i.test(name)) return true;
  return false;
}

export function projectInitialFromRoot(root: string): string {
  return projectNameFromRoot(root).slice(0, 1).toUpperCase();
}

/** Watchpost live cover endpoint (no second copy stored). */
export function watchpostCoverUrl(root: string): string {
  return `http://localhost:6010/api/projects/${encodeURIComponent(projectNameFromRoot(root))}/cover`;
}

/** Deterministic subtle background tint for letter-tile fallback when a project has no cover. */
export function projectTileTint(root: string): string {
  const palette = ["#2c3a35", "#3a3330", "#2f3340", "#3a2f3a", "#33392e", "#2d373d"];
  const name = projectNameFromRoot(root);
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = ((hash << 5) - hash + name.charCodeAt(i)) | 0;
  }
  return palette[Math.abs(hash) % palette.length];
}

/**
 * Choosing a project NEVER reorders the list. Pinned projects stay in their
 * pinned order; remaining projects stay in deterministic alphabetical order.
 */
export function stableOrderedProjects(roots: string[], pinnedRoots: string[]) {
  const unique = [...new Set(roots)];
  const pinnedSet = new Set(pinnedRoots.filter((r) => unique.includes(r)));
  const pinned = pinnedRoots.filter((r) => pinnedSet.has(r));
  const rest = unique
    .filter((r) => !pinnedSet.has(r))
    .sort((a, b) => projectNameFromRoot(a).localeCompare(projectNameFromRoot(b), "en", { sensitivity: "base" }));
  return { pinned, rest };
}

export function togglePinnedProject(pinned: string[], root: string): string[] {
  return pinned.includes(root) ? pinned.filter((item) => item !== root) : [...pinned, root];
}

export function boardColumnForTask(task: Pick<MasterPlanTask, "status" | "rawStatus" | "title">): BoardColumnId {
  const raw = (task.rawStatus ?? "").trim().toLowerCase();
  if (task.status === "done" || raw === "done" || raw === "shipped" || raw === "completed") return "done";
  if (task.status === "blocked" || /\b(blocked|waiting|needs?\s*input|decision)\b/i.test(raw)) return "waiting";
  if (/\b(review|verifying|in[ _-]review)\b/i.test(raw)) return "review";
  if (task.status === "in-progress" || /\b(working|in[ _-]progress|active|wip)\b/i.test(raw)) return "working";
  return "todo";
}

export function taskAreaForTask(
  task: Pick<MasterPlanTask, "title" | "detail">,
  projectRoot?: string,
): TaskAreaId | null {
  // TermFleet-specific domain badges must NEVER be forced onto other projects.
  if (projectRoot && projectNameFromRoot(projectRoot).toLowerCase() !== "termfleet") {
    return null;
  }
  // Classify from the cleaned title only, never from long historical progress notes.
  const text = cleanTaskTitle(task.title).toLowerCase();
  if (/\b(design|mockup|ui|css|layout|board|kanban|tooltip|redesign)\b/i.test(text) || /(עיצוב|לוח משימות)/.test(text)) return "design";
  if (/\b(parallel|board claim|worktree|starter|helper|codex builder|claim)\b/i.test(text) || /(סוכנים במקביל|עוזר)/.test(text)) return "agents";
  if (/\b(release|ship|backup|deploy|gate|watchpost)\b/i.test(text) || /(שחרור|גיבוי)/.test(text)) return "rel";
  if (/\b(bot|phone|mobile|chat|whatsapp|telegram|coach)\b/i.test(text) || /(בוט|טלפון|סלולרי|צ'אט)/.test(text)) return "bots";
  if (/\b(terminal|map|pane|canvas|pty|hebrew|bidi|cursor|scroll)\b/i.test(text) || /(מסוף|טרמינל|מפה)/.test(text)) return "term";
  return null;
}

export function taskKindForTask(task: Pick<MasterPlanTask, "title" | "detail" | "status" | "rawStatus">): TaskKindId {
  const text = cleanTaskTitle(task.title).toLowerCase();
  if (task.status === "blocked" || /\b(question|approve|choice|decide)\b/i.test(text) || /(שאלה|לאשר|לבחור)/.test(text)) return "question";
  if (/\b(refactor|cleanup|archive|modular|dead_code|oversized)\b/i.test(text) || /(פירוק|ניקוי)/.test(text)) return "cleanup";
  if (/\b(research|investigate|find why|evaluat|scorecard)\b/i.test(text) || /מחקר/.test(text)) return "research";
  if (/\b(fix|bug|stuck|broken|crash|error|clip|fail)\b/i.test(text) || /(תקלה|תקוע|נחתך)/.test(text)) return "bug";
  if (/\b(design|screen|mockup|board|ui|tooltip)\b/i.test(text) || /(מסך|עיצוב|לוח)/.test(text)) return "screen";
  return "feature";
}

export function taskOwnersForTask(task: Pick<MasterPlanTask, "title" | "detail">): TaskOwnerId[] {
  // Only match explicit owner attribution in the title, never incidental mentions in history notes.
  const text = task.title;
  const owners: TaskOwnerId[] = [];
  if (/\bantigravity\b/i.test(text)) owners.push("Ag");
  if (/\bcodex\b/i.test(text)) owners.push("Cx");
  if (/\b(claude|manager)\b/i.test(text)) owners.push("Cl");
  if ((/\bnoam\b/i.test(text) || /נועם/.test(text)) && owners.length === 0) owners.push("N");
  return owners.slice(0, 2);
}

export type OwnerFilterValue = "all" | TaskOwnerId | "none";

export const OWNER_FILTER_ORDER: OwnerFilterValue[] = ["all", "Cl", "Cx", "Ag", "N", "none"];

export const OWNER_FILTER_LABELS: Record<OwnerFilterValue, string> = {
  all: "אחראים: הכל",
  Cl: "אחראי: Claude",
  Cx: "אחראי: Codex",
  Ag: "אחראי: Antigravity",
  N: "אחראי: נועם",
  none: "ללא אחראי",
};

export function matchesOwnerFilter(
  task: Pick<MasterPlanTask, "title" | "detail">,
  filter: OwnerFilterValue,
): boolean {
  if (filter === "all") return true;
  const owners = taskOwnersForTask(task);
  if (filter === "none") return owners.length === 0;
  return owners.includes(filter);
}

const STATUS_WORD =
  /^(?:in[ _-]?progress|todo|to[ -]do|done|blocked|pending|planned|proposed|review|in[ _-]review|verifying|wip|next|open|ready|paused|stuck|shipped)$/i;
const CODE_TOKEN =
  /^(?:p[0-4]|xs|s|m|l|xl|[sml]\s*[–-]\s*[sml]|[a-z]{1,4}-?\d+(?:[–-][a-z]?\d+)?…?|[a-z]{1,4}-\d+|noam\s+r-\d+(?:\/r-\d+)*)$/i;
const FILE_TOKEN =
  /^(?:see\s+)?[\w./-]+\.(?:md|mdx|ts|tsx|js|mjs|json|py|sh|rs|html|css)$/i;

function isBookkeeping(inner: string) {
  const tokens = inner
    .split(/\s*(?:[,;/·&+]|\band\b)\s*/)
    .map((token) => token.trim())
    .filter(Boolean);
  return (
    tokens.length > 0 &&
    tokens.every(
      (token) =>
        STATUS_WORD.test(token) ||
        CODE_TOKEN.test(token) ||
        FILE_TOKEN.test(token),
    )
  );
}

export function cleanTaskTitle(raw: string): string {
  const withoutProgress = raw.split(/\s+—\s+Progress:/)[0] ?? raw;
  const cleaned = withoutProgress
    .replace(/^TASK\s+P[0-4](?:\s+[A-Z]+)?:\s*/i, "")
    .replace(/^(?:LANE\s+[^;]+;\s*)+/i, "")
    .replace(/^(?:DEPENDS\s+ON\s+[^;]+;\s*)+/i, "")
    .replace(/^(?:QUIET\s+REDESIGN|MANAGER\s+AGENT)\s+\d+\/\d+\s*[—–-]\s*/i, "")
    .replace(/\s*\[[^\]]*\]\s*/g, " ")
    .replace(/\s+[—–-]+\s*plan:.*$/i, "")
    .replace(/\s*\(([^()]*)\)/g, (match, inner: string) =>
      isBookkeeping(inner) ? "" : match,
    )
    .replace(/\s*\(([^()]*)$/, (match, inner: string) =>
      isBookkeeping(inner.replace(/…$/, "")) ? "" : match,
    )
    .replace(/\*\*/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s*[—–:;,-]\s*$/, "")
    .trim();
  return cleaned || withoutProgress.trim();
}


const PRESERVED_TOKENS: Record<string, string> = {
  api: "API",
  ui: "UI",
  ux: "UX",
  rtl: "RTL",
  ltr: "LTR",
  sql: "SQL",
  sqlite: "SQLite",
  db: "DB",
  cli: "CLI",
  pr: "PR",
  id: "ID",
  ids: "IDs",
  url: "URL",
  ssh: "SSH",
  pty: "PTY",
  css: "CSS",
  html: "HTML",
  json: "JSON",
  mcp: "MCP",
  ai: "AI",
  os: "OS",
  pc: "PC",
  qa: "QA",
  github: "GitHub",
  noam: "Noam",
  claude: "Claude",
  codex: "Codex",
  termfleet: "TermFleet",
  watchpost: "Watchpost",
  flowstate: "FlowState",
  p0: "P0",
  p1: "P1",
  p2: "P2",
  p3: "P3",
  p4: "P4",
};

function softenAllCaps(text: string): string {
  const letters = text.match(/[A-Za-z]/g);
  if (!letters || letters.length < 8) return text;
  const upperCount = letters.filter((ch) => ch >= "A" && ch <= "Z").length;
  if (upperCount / letters.length < 0.75) return text;
  const lowered = text.toLowerCase();
  const capitalized = lowered.replace(/[a-z]/, (ch) => ch.toUpperCase());
  return capitalized.replace(/\b[a-z0-9]+\b/g, (word) => PRESERVED_TOKENS[word] ?? word);
}

/**
 * Produces a calm, scannable card headline from raw MASTER_PLAN.md task text:
 * - strips leading duplicate section numbers (16.6 16.6, 4.4 P0)
 * - moves trailing parenthetical notes & long `: explanation` tails into `overflow`
 * - softens ALL CAPS shouting into readable Sentence case
 * - trims dangling unclosed punctuation/backticks
 */
export function formatCardTitle(raw: string): { headline: string; overflow: string | null } {
  let text = cleanTaskTitle(raw)
    // Strip leading section/step numbers (including duplicates like "16.6 16.6" or "11.20 11.8")
    .replace(/^(?:\d+(?:\.\d+)+[a-z]?\s+)+/i, "")
    // Strip leading priority token like "P0 " / "P1 "
    .replace(/^P[0-4]\s+/i, "")
    .trim();

  const overflowParts: string[] = [];

  // Strip trailing parenthetical (complete or truncated) when a meaningful headline precedes it.
  const parenIndex = text.indexOf(" (");
  if (parenIndex >= 14) {
    const tail = text.slice(parenIndex + 1).trim();
    text = text.slice(0, parenIndex).trim();
    if (tail) overflowParts.push(tail);
  }

  // Split "Short headline: long detail" so the card face stays crisp.
  const colonIndex = text.indexOf(": ");
  if (colonIndex >= 12 && colonIndex <= 68 && text.length - colonIndex > 18) {
    const tail = text.slice(colonIndex + 2).trim();
    text = text.slice(0, colonIndex).trim();
    if (tail) overflowParts.unshift(tail);
  }

  // Remove dangling unclosed backtick fragments or trailing punctuation.
  text = text
    .replace(/`[^`]*$/, "")
    .replace(/[\s,;:\-—–]+$/, "")
    .trim();

  const headline = softenAllCaps(text || cleanTaskTitle(raw));
  const overflow = overflowParts.length > 0 ? overflowParts.join(" · ") : null;
  return { headline, overflow };
}

export type BoardSortMode = "priority" | "newest" | "id";

export const SORT_LABELS: Record<BoardSortMode, string> = {
  priority: "עדיפות",
  newest: "חדש קודם",
  id: "מזהה",
};

function priorityRank(priority?: string): number {
  if (!priority) return 9;
  const match = /^P(\d+)$/i.exec(priority.trim());
  return match ? Number(match[1]) : 9;
}

function taskIdNumber(id: string): number {
  const matches = id.match(/\d+/g);
  if (!matches || matches.length === 0) return 0;
  return Number(matches[matches.length - 1]);
}

export type CalmBoardColumnId = "todo" | "working" | "review" | "done";

export function isWaitingOnNoam(task: Pick<MasterPlanTask, "status" | "rawStatus" | "title">): boolean {
  return boardColumnForTask(task) === "waiting";
}

/**
 * Approved calm 4-column mapping (docs/design/task-board-calm-2026-11-29/desktop.html):
 * לעשות (todo + waiting, with waiting cards marked '◆ מחכה לך'), בעבודה, בבדיקה, הושלם.
 */
export function calmColumnForTask(task: Pick<MasterPlanTask, "status" | "rawStatus" | "title">): CalmBoardColumnId {
  const col = boardColumnForTask(task);
  return col === "waiting" ? "todo" : col;
}

/** Count semicolon-separated progress notes for the quiet footer speech-bubble counter. */
export function taskNoteCount(task: Pick<MasterPlanTask, "title" | "detail">): number {
  const detail = (task.detail ?? "").trim();
  if (!detail) return 0;
  return detail.split(";").map((s) => s.trim()).filter(Boolean).length;
}

/**
 * Side picker rule (Noam 29 Nov): only projects that actually have a plan AND
 * open work appear in the default list; selecting a project never reorders it.
 */
export function splitProjectsByOpenWork(
  roots: string[],
  openCountByRoot: Record<string, number>,
): { active: string[]; other: string[] } {
  const ordered = [...new Set(roots)].sort((a, b) =>
    projectNameFromRoot(a).localeCompare(projectNameFromRoot(b), "en", { sensitivity: "base" }),
  );
  const active: string[] = [];
  const other: string[] = [];
  for (const root of ordered) {
    if ((openCountByRoot[root] ?? 0) > 0) active.push(root);
    else other.push(root);
  }
  return { active, other };
}

export function sortTasksForBoard<T extends Pick<MasterPlanTask, "id" | "priority">>(
  tasks: T[],
  mode: BoardSortMode,
): T[] {
  const copy = [...tasks];
  if (mode === "newest") {
    return copy.sort((a, b) => taskIdNumber(b.id) - taskIdNumber(a.id) || b.id.localeCompare(a.id));
  }
  if (mode === "id") {
    return copy.sort((a, b) => taskIdNumber(a.id) - taskIdNumber(b.id) || a.id.localeCompare(b.id));
  }
  return copy.sort(
    (a, b) =>
      priorityRank(a.priority) - priorityRank(b.priority) ||
      taskIdNumber(a.id) - taskIdNumber(b.id) ||
      a.id.localeCompare(b.id),
  );
}

const GENERIC_PARENT_DIRS = new Set([
  "",
  "home",
  "users",
  "endlessblink",
  "media",
  "data",
  "my-projects",
  "ai-development",
  "projects",
  "repos",
  "workspace",
  "scratch",
]);

/** Derive a clean category folder name from a project's parent directory on disk. */
export function projectCategoryFromRoot(root: string): string {
  const cleaned = String(root || "").trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (!cleaned) return "כללי";
  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length < 2) return "כללי";
  const parent = parts[parts.length - 2];
  if (!parent || GENERIC_PARENT_DIRS.has(parent.toLowerCase())) {
    return "כללי";
  }
  return parent;
}

export interface ProjectCategoryGroup {
  id: string;
  label: string;
  isPinnedGroup?: boolean;
  roots: string[];
}

export function groupProjectsByCategory(
  roots: string[],
  pinnedRoots: readonly string[],
  options: { separatePinned?: boolean } = {},
): ProjectCategoryGroup[] {
  const separatePinned = Boolean(options.separatePinned);
  const pinnedSet = new Set(pinnedRoots);
  const pinnedList: string[] = [];
  const byCategory = new Map<string, string[]>();

  for (const root of roots) {
    if (separatePinned && pinnedSet.has(root)) {
      pinnedList.push(root);
      continue;
    }
    const category = projectCategoryFromRoot(root);
    const list = byCategory.get(category) ?? [];
    list.push(root);
    byCategory.set(category, list);
  }

  const groups: ProjectCategoryGroup[] = [];
  if (pinnedList.length > 0) {
    groups.push({
      id: "__pinned__",
      label: "מוצמדים",
      isPinnedGroup: true,
      roots: pinnedList,
    });
  }

  const sortedCategories = [...byCategory.keys()].sort((a, b) => {
    if (a === "כללי") return 1;
    if (b === "כללי") return -1;
    return a.localeCompare(b, "en", { sensitivity: "base" });
  });

  for (const cat of sortedCategories) {
    groups.push({
      id: cat,
      label: cat,
      roots: byCategory.get(cat) ?? [],
    });
  }

  return groups;
}
