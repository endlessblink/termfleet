import { Puzzle, X } from "lucide-react";
import { BUILT_IN_PLUGINS } from "../plugins/registry";
import { normalizeProjectKey, usePluginStore } from "../plugins/pluginStore";

interface PluginsSettingsModalProps {
  open: boolean;
  onClose: () => void;
  activeProjectRoot?: string | null;
  activeProjectName?: string | null;
}

export function PluginsSettingsModal({
  open,
  onClose,
  activeProjectRoot,
  activeProjectName,
}: PluginsSettingsModalProps) {
  const settings = usePluginStore((state) => state.settings);
  const togglePlugin = usePluginStore((state) => state.togglePlugin);
  const setMasterPlanProjectEnabled = usePluginStore(
    (state) => state.setMasterPlanProjectEnabled,
  );

  if (!open) return null;

  const projectKey = normalizeProjectKey(activeProjectRoot || "");
  const projectMasterPlanOn = projectKey
    ? Boolean(settings.masterPlanProjects[projectKey])
    : false;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="תוספים מובנים ב-TermFleet"
      dir="rtl"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        background: "rgba(0, 0, 0, 0.58)",
        display: "grid",
        placeItems: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(560px, 100%)",
          maxHeight: "85vh",
          overflowY: "auto",
          background: "var(--surface-panel, #161618)",
          border: "1px solid var(--border-subtle, #2c2c30)",
          borderRadius: 14,
          padding: 20,
          color: "var(--text-primary, #ececee)",
          boxShadow: "0 20px 60px rgba(0, 0, 0, 0.55)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingBottom: 12,
            borderBottom: "1px solid var(--border-subtle, #2c2c30)",
            marginBottom: 14,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Puzzle size={18} aria-hidden="true" />
            <div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 500 }}>
                תוספים מובנים (Core Plugins)
              </h2>
              <div style={{ fontSize: 12.5, color: "var(--text-secondary, #9a9aa2)" }}>
                הפעל או כבה תצוגות ויכולות מעל ליבת הטרמינלים
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label="סגור הגדרות תוספים"
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--text-secondary, #9a9aa2)",
              cursor: "pointer",
              padding: 6,
              borderRadius: 8,
              display: "grid",
              placeItems: "center",
            }}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          {BUILT_IN_PLUGINS.map((plugin) => {
            const on = Boolean(settings.enabled[plugin.id]);
            return (
              <div
                key={plugin.id}
                data-testid={`plugin-row-${plugin.id}`}
                style={{
                  border: "1px solid var(--border-subtle, #2a2a2e)",
                  borderRadius: 10,
                  padding: "12px 14px",
                  background: "var(--surface-elevated, #1c1c20)",
                  display: "grid",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 500 }}>
                      {plugin.hebrewName}
                    </div>
                    <div style={{ fontSize: 12.5, color: "var(--text-secondary, #9a9aa2)", marginTop: 2 }}>
                      {plugin.hebrewDescription}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={`הפעל או כבה ${plugin.hebrewName}`}
                    onClick={() => togglePlugin(plugin.id)}
                    style={{
                      minWidth: 52,
                      height: 28,
                      borderRadius: 999,
                      border: "1px solid var(--border-subtle, #3a3a40)",
                      background: on ? "var(--accent-fill, #d97757)" : "#26262a",
                      color: on ? "#141414" : "#9a9aa2",
                      fontSize: 12,
                      fontWeight: 500,
                      cursor: "pointer",
                      padding: "0 10px",
                    }}
                  >
                    {on ? "פעיל" : "כבוי"}
                  </button>
                </div>

                {plugin.supportsPerProjectToggle && on && projectKey && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingTop: 8,
                      borderTop: "1px dashed var(--border-subtle, #2c2c32)",
                      fontSize: 12.5,
                      color: "var(--text-secondary, #b0b0b8)",
                    }}
                  >
                    <span>
                      תיאום סוכנים ו-git floor לפרויקט הנוכחי ({activeProjectName || projectKey})
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={projectMasterPlanOn}
                      onClick={() =>
                        setMasterPlanProjectEnabled(projectKey, !projectMasterPlanOn)
                      }
                      style={{
                        minWidth: 52,
                        height: 24,
                        borderRadius: 999,
                        border: "1px solid var(--border-subtle, #3a3a40)",
                        background: projectMasterPlanOn ? "#4e8a6b" : "#26262a",
                        color: projectMasterPlanOn ? "#f5f5f5" : "#9a9aa2",
                        fontSize: 11.5,
                        cursor: "pointer",
                        padding: "0 9px",
                      }}
                    >
                      {projectMasterPlanOn ? "מופעל" : "כבוי"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
