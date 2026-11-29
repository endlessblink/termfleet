import { CaretDown, CaretRight, Trash, X } from "@phosphor-icons/react";
import { recoverySessionReviewKey, type RecoverySessionRecord } from "../stores/workspace";
import { recoverySessionLabel } from "./workbenchSidebarHelpers";
import { styles } from "./workbenchSidebarStyles";

export interface WorkbenchSidebarRecoveryProps {
  recoverySessionsForDisplay: RecoverySessionRecord[];
  recoveryOpen: boolean;
  onToggleOpen: () => void;
  dismissRecoverySessions: (keys: string[]) => void;
  restoreRecoverySession: (sessionId: string) => Promise<void>;
  hasTauriRuntime: boolean;
}

export function WorkbenchSidebarRecovery({
  recoverySessionsForDisplay,
  recoveryOpen,
  onToggleOpen,
  dismissRecoverySessions,
  restoreRecoverySession,
  hasTauriRuntime,
}: WorkbenchSidebarRecoveryProps) {
  if (recoverySessionsForDisplay.length === 0) return null;
  return (
    <div
      data-testid="sidebar-recovery-list"
      data-open={recoveryOpen ? "true" : "false"}
      style={{
        display: "grid",
        gap: 1,
        margin: "0 0 8px",
        maxHeight: recoveryOpen ? 260 : undefined,
        overflowY: recoveryOpen ? "auto" : undefined,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
        <button
          type="button"
          data-testid="sidebar-recovery-toggle"
          style={styles.projectSectionToggle}
          aria-expanded={recoveryOpen}
          title="Recovery review: closed-by-you sessions stay listed for clarity and cannot be restored."
          onClick={onToggleOpen}
        >
          {recoveryOpen ? <CaretDown size={12} /> : <CaretRight size={12} />}
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {recoverySessionsForDisplay.length === 1
              ? "1 closed session"
              : `${recoverySessionsForDisplay.length} closed sessions`}
          </span>
          <span aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => dismissRecoverySessions(recoverySessionsForDisplay.map(recoverySessionReviewKey))}
          style={styles.projectHeaderButton}
          title="Clear all recovery review entries"
          aria-label="Clear all recovery review entries"
          data-testid="sidebar-recovery-clear-all"
        >
          <Trash size={13} />
        </button>
      </div>
      {recoveryOpen &&
        recoverySessionsForDisplay.map((session) => {
          const title = session.cwd?.split("/").filter(Boolean).pop() ?? "Unknown folder";
          const canRestore = session.lifecycle !== "intentional-kill";
          return (
            <div
              key={session.id}
              style={{
                minWidth: 0,
                height: 28,
                display: "flex",
                alignItems: "center",
                gap: 4,
                padding: "0 0 0 27px",
              }}
              title={`${recoverySessionLabel(session)} · ${session.id}${session.providerSessionId ? ` · conversation ${session.providerSessionId}` : ""}`}
            >
              <span
                style={{
                  minWidth: 0,
                  flex: 1,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-secondary)",
                  fontSize: 12,
                }}
              >
                {title}
              </span>
              <button
                type="button"
                disabled={!canRestore || !hasTauriRuntime}
                onClick={() => void restoreRecoverySession(session.id)}
                style={{
                  height: 22,
                  padding: "0 6px",
                  border: "none",
                  borderRadius: "var(--radius-sm)",
                  background: "transparent",
                  color: "var(--text-secondary)",
                  fontFamily: "var(--font-ui)",
                  fontSize: 11,
                  fontWeight: 500,
                  cursor: canRestore && hasTauriRuntime ? "pointer" : "default",
                  opacity: canRestore && hasTauriRuntime ? 1 : 0.45,
                }}
                title={canRestore ? "Restore this exact session by its durable id" : "Closed by you; restoration is disabled"}
              >
                {canRestore ? "Review" : "Closed"}
              </button>
              <button
                type="button"
                onClick={() => dismissRecoverySessions([recoverySessionReviewKey(session)])}
                style={{ ...styles.projectHeaderButton, flexShrink: 0 }}
                title={`Clear recovery entry for ${title}`}
                aria-label={`Clear recovery entry for ${title}`}
                data-testid="sidebar-recovery-clear-entry"
              >
                <X size={13} />
              </button>
            </div>
          );
        })}
    </div>
  );
}
