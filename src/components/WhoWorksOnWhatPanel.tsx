import { groupTasksForWhoWorksOnWhat } from "../lib/whoWorksOnWhatModel";
import type { ProjectTask } from "./ProjectPlansBoardCard";
import { isWaitingOnNoam, taskOwnersForTask } from "../lib/projectPlansBoardModel";

const OWNER_NAMES: Record<string, string> = {
  Ag: "Antigravity",
  Cx: "Codex",
  Cl: "Claude",
  N: "Noam",
};

interface WhoWorksOnWhatPanelProps {
  projectName: string;
  tasks: ProjectTask[];
}

export function WhoWorksOnWhatPanel({ projectName, tasks }: WhoWorksOnWhatPanelProps) {
  const summary = groupTasksForWhoWorksOnWhat(
    tasks.map((t) => {
      const owners = taskOwnersForTask(t);
      const ownerLabel = owners.length > 0 ? owners.map((o) => OWNER_NAMES[o] || o).join(" · ") : "Agent";
      return {
        id: t.id,
        title: t.title,
        status: t.status,
        owner: ownerLabel,
        waitingOnNoam: isWaitingOnNoam(t),
      };
    }),
  );

  const recentInside = summary.inProject.slice(0, 12);

  return (
    <div dir="rtl" className="ww-desktop-panel" style={{ maxWidth: 760, margin: "0 auto", padding: "18px 16px 36px" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, paddingBottom: 12, borderBottom: "1px solid var(--border-subtle)", marginBottom: 18 }}>
        <h2 style={{ fontSize: 16, fontWeight: 500, margin: 0 }}>מי עובד על מה</h2>
        <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{projectName}</span>
      </div>

      {summary.needsDecision.length > 0 && (
        <section style={{ marginBottom: 20 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: 13, fontWeight: 500, color: "var(--ansi-yellow)", marginBottom: 8 }}>
            <span>◆</span>
            <span>צריך החלטה</span>
            <span style={{ fontWeight: 400 }}>{summary.needsDecision.length}</span>
          </div>
          <div style={{ display: "grid", gap: 10 }}>
            {summary.needsDecision.map((item) => (
              <div key={item.id} style={{ border: "1px solid var(--border-strong)", borderRadius: 12, background: "var(--surface-raised)", padding: 14 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span style={{ width: 28, height: 28, borderRadius: 8, background: "var(--border-default)", border: "1px solid var(--border-subtle)", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 500, flex: "none" }}>{item.initial}</span>
                  <span dir="auto" style={{ fontSize: 16, fontWeight: 500, flex: 1, minWidth: 0 }}>{item.title}</span>
                  <span style={{ fontSize: 12, color: "var(--state-idle)", whiteSpace: "nowrap" }}>{item.owner}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {summary.inFolder.length > 0 && (
        <section style={{ marginBottom: 20 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: 13, fontWeight: 500, color: "var(--state-idle)", marginBottom: 8 }}>
            <span>בעבודה אצל סוכן</span>
            <span style={{ fontWeight: 400 }}>{summary.inFolder.length}</span>
          </div>
          <div style={{ border: "1px solid var(--border-subtle)", borderRadius: 12, background: "var(--surface-base)" }}>
            {summary.inFolder.map((item, idx) => (
              <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px", borderTop: idx === 0 ? "none" : "1px solid #2a2a2e" }}>
                <span style={{ width: 28, height: 28, borderRadius: 8, background: "var(--surface-raised)", border: "1px solid var(--border-subtle)", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 500, flex: "none" }}>{item.initial}</span>
                <span dir="auto" style={{ fontSize: 14, flex: 1, minWidth: 0 }}>{item.title}</span>
                <span style={{ fontSize: 12, color: "var(--state-idle)", whiteSpace: "nowrap" }}>{item.owner}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {recentInside.length > 0 && (
        <section style={{ marginBottom: 20 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: 13, fontWeight: 500, color: "var(--state-idle)", marginBottom: 8 }}>
            <span>בתוך הפרויקט (הושלם)</span>
            <span style={{ fontWeight: 400 }}>{summary.inProject.length}</span>
          </div>
          <div style={{ border: "1px solid var(--border-subtle)", borderRadius: 12, background: "var(--surface-base)" }}>
            {recentInside.map((item, idx) => (
              <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px", borderTop: idx === 0 ? "none" : "1px solid #2a2a2e" }}>
                <span style={{ width: 28, height: 28, borderRadius: 8, background: "var(--surface-raised)", border: "1px solid var(--border-subtle)", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 500, flex: "none" }}>{item.initial}</span>
                <span dir="auto" style={{ fontSize: 14, flex: 1, minWidth: 0 }}>{item.title}</span>
                <span style={{ fontSize: 12, color: "var(--state-idle)", whiteSpace: "nowrap" }}>{item.owner}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {summary.needsDecision.length === 0 && summary.inFolder.length === 0 && recentInside.length === 0 && (
        <p style={{ fontSize: 13, color: "var(--state-idle)", marginTop: 18 }}>
          אין עדיין משימות פעילות להצגה בפרויקט הזה.
        </p>
      )}
    </div>
  );
}
