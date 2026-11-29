// S2.132 — Desktop model for the approved "Who works on what" view (variant B).
// Groups tasks / live work into 3 plain buckets: Needs a decision, In agent folder, Inside the project.

export type WorkLaneBucket = "needs-decision" | "in-folder" | "in-project";

export interface WorkLaneItem {
  id: string;
  title: string;
  owner: string;
  initial: string;
  bucket: WorkLaneBucket;
  detail?: string;
}

export interface WhoWorksOnWhatSummary {
  needsDecision: WorkLaneItem[];
  inFolder: WorkLaneItem[];
  inProject: WorkLaneItem[];
}

export function ownerInitial(owner: string): string {
  const s = String(owner || "").trim();
  if (/codex/i.test(s)) return "X";
  if (/claude|opus|sonnet/i.test(s)) return "C";
  if (/antigravity|gemini/i.test(s)) return "A";
  return (Array.from(s)[0] || "?").toUpperCase();
}

export function groupTasksForWhoWorksOnWhat(
  tasks: ReadonlyArray<{
    id: string;
    title: string;
    status: string;
    owner?: string | null;
    waitingOnNoam?: boolean;
  }>,
): WhoWorksOnWhatSummary {
  const needsDecision: WorkLaneItem[] = [];
  const inFolder: WorkLaneItem[] = [];
  const inProject: WorkLaneItem[] = [];

  for (const t of tasks) {
    const status = String(t.status || "").toLowerCase();
    const owner = String(t.owner || "").trim() || "Agent";
    const itemBase = {
      id: t.id,
      title: t.title,
      owner,
      initial: ownerInitial(owner),
    };
    if (t.waitingOnNoam || status === "review" || status === "verifying") {
      needsDecision.push({ ...itemBase, bucket: "needs-decision" });
    } else if (status === "in_progress" || status === "working") {
      inFolder.push({ ...itemBase, bucket: "in-folder" });
    } else if (status === "done") {
      inProject.push({ ...itemBase, bucket: "in-project" });
    }
  }

  return { needsDecision, inFolder, inProject };
}
