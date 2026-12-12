// Plain words for the Watchpost panel (Noam, 12 Dec 2026: "really bad and unusable"). Watchpost titles arrive
// as engineering notes ("Canvas group echo-stomp (BUG-1799 residue) 🔄"); the panel shows one calm line instead.
import type { Project } from "./watchpostClient";

const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu;

/** One readable line: no emoji, no bug ids, no "H1:" codes, no trailing notes in brackets. */
export function plainTitle(raw: string): string {
  let t = String(raw ?? "").replace(EMOJI, " ");
  t = t.replace(/^\s*(?:\[[^\]]{1,24}\]|[A-Z]{1,4}\d{0,3}[-.]?\d{0,5})\s*[:：-]\s+/u, ""); // "H1: ", "BUG-12: ", "[P1] "
  for (let i = 0; i < 3; i++) t = t.replace(/\s*\([^()]*\)\s*$/u, ""); // "(BUG-1899 residue)", "(GPT)"
  t = t.replace(/\s*[—–-]\s*$/u, "");
  t = t.replace(/\b[A-Z]{2,6}-\d{2,6}\b/g, "").replace(/\s{2,}/g, " ").trim();
  t = t.replace(/^[,;:—–-]\s*|\s*[,;:—–-]$/gu, "").trim();
  return t || String(raw ?? "").replace(EMOJI, "").trim();
}

/** Projects with no task list stay out of the picker. Older Watchpost builds send names only: keep those. */
export function projectHasTasks(p: Project): boolean {
  const x = p as Project & Record<string, unknown>;
  if (x.has_tasks === false || x.hasTasks === false || x.task_store === false) return false;
  for (const k of ["task_count", "tasks", "open_tasks", "taskCount"]) {
    const v = x[k];
    if (typeof v === "number") return v > 0;
    if (Array.isArray(v)) return v.length > 0;
  }
  return true;
}

/** Dot colour for a task status, by meaning, so a new status never breaks the screen. */
export function statusTone(status: string): string | undefined {
  const s = String(status ?? "").toLowerCase();
  if (/block|stuck|fail|error/.test(s)) return "bad";
  if (/review|verif|wait|approv|test/.test(s)) return "wait";
  if (/progress|doing|build|active|work/.test(s)) return "work";
  return undefined;
}

/** "לפני שעה", "לפני 3 שעות", "אתמול", "לפני 4 ימים". Empty when unknown. */
export function timeAgo(iso?: string, now = Date.now()): string {
  if (!iso) return "";
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return "";
  const min = Math.max(0, Math.round((now - at) / 60_000));
  if (min < 2) return "עכשיו";
  if (min < 60) return `לפני ${min} דקות`;
  const h = Math.round(min / 60);
  if (h === 1) return "לפני שעה";
  if (h === 2) return "לפני שעתיים";
  if (h < 24) return `לפני ${h} שעות`;
  const d = Math.round(h / 24);
  if (d === 1) return "אתמול";
  if (d === 2) return "לפני יומיים";
  return `לפני ${d} ימים`;
}

const RECENT_KEY = "termfleet.watchpost.recentProjects";
export function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 5) : [];
  } catch { return []; }
}
export function rememberRecent(name: string): void {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([name, ...readRecent().filter((n) => n !== name)].slice(0, 5))); } catch { /* private mode */ }
}
