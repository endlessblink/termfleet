import { ProjectPlansBoard } from "./ProjectPlansBoard";
import { usePluginEnabled, usePluginStore } from "../plugins/pluginStore";

export function AgentOperationsBoard() {
  const masterPlanEnabled = usePluginEnabled("master-plan");
  const setPluginEnabled = usePluginStore((state) => state.setPluginEnabled);

  return (
    <div
      style={{ width: "100%", height: "100%", minWidth: 0, minHeight: 0, overflow: "hidden" }}
      data-testid="agent-operations-board"
    >
      {masterPlanEnabled ? (
        <ProjectPlansBoard />
      ) : (
        <div
          dir="rtl"
          style={{
            height: "100%",
            display: "grid",
            placeItems: "center",
            padding: 24,
            color: "var(--text-secondary, #9a9aa2)",
            textAlign: "center",
          }}
        >
          <div style={{ display: "grid", gap: 12, justifyItems: "center" }}>
            <div style={{ fontSize: 15, color: "var(--text-primary, #ececee)" }}>
              תוסף לוח המשימות (`master-plan`) כבוי כרגע.
            </div>
            <button
              type="button"
              onClick={() => setPluginEnabled("master-plan", true)}
              style={{
                padding: "8px 16px",
                borderRadius: 10,
                border: "1px solid var(--btn-primary-border, rgba(232, 162, 131, 0.52))",
                background: "var(--btn-primary-bg, #1a1917)",
                color: "var(--btn-primary-fg, #f0b49a)",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              הפעל תוסף לוח משימות
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
