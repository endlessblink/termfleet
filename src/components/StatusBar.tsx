import {authoritativeSessionView} from "../lib/sessionStateAdapter";
import { CSSProperties, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Activity, Bot, CirclePlay, Gauge } from "lucide-react";
import { OPEN_WORKSTREAM_QUEST_EVENT } from "./GamificationPanel";
import {
  agentConnectResultText,
  agentsNeedingConnection,
  CONNECT_AGENTS_EVENT,
  runAgentConnect,
  type AgentConnectSummary,
} from "../lib/agentConnect";
import { useWorkspaceStore } from "../stores/workspace";
import { processStatusColor } from "../lib/agentState";
import { pathTail, projectNameFor, projectRootFor, projectSessionCount } from "../lib/projectDisplay";
import { classifySystemPressure, type SystemPressureSnapshot, type SystemPressureSummary } from "../lib/systemPressure";
import { healthItems, healthLine } from "../lib/statusHealth";

// ── Styles ────────────────────────────────────────────────────────────────────

const styles: Record<string, CSSProperties> = {
  bar: {
    height: "var(--statusbar-height)",
    background: "var(--surface-chrome)",
    color: "var(--text-secondary)",
    borderTop: "1px solid var(--border-default)",
    display: "flex",
    alignItems: "center",
    paddingLeft: 12,
    paddingRight: 12,
    fontSize: 11,
    fontFamily: "var(--font-ui)",
    gap: 8,
    userSelect: "none",
    flexShrink: 0,
  },
  left: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    flex: 1,
    overflow: "hidden",
  },
  right: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    flexShrink: 0,
  },
  chip: {
    height: 18,
    display: "flex",
    alignItems: "center",
    gap: 5,
    padding: "0 2px",
    border: "1px solid transparent",
    borderRadius: "var(--radius-sm)",
    background: "transparent",
    color: "var(--text-secondary)",
    minWidth: 0,
  },
  chipActive: {
    borderColor: "transparent",
    background: "var(--surface-selected)",
    color: "var(--text-primary)",
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: "50%",
    flexShrink: 0,
  },
  value: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    overflow: "hidden",
    minWidth: 0,
  },
  text: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    minWidth: 0,
  },
  muted: {
    color: "var(--text-secondary)",
  },
  mono: {
    fontFamily: "var(--font-mono)",
    fontSize: 11,
    color: "var(--text-tertiary)",
    fontVariantNumeric: "tabular-nums",
  },
  icon: {
    flexShrink: 0,
  },
};


// ── StatusBar ─────────────────────────────────────────────────────────────────

export function StatusBar() {
  const [systemPressure, setSystemPressure] = useState<SystemPressureSummary | null>(null);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const workstreamQuestEnabled = useWorkspaceStore(
    (s) => s.workspaceUiState.workstreamQuestEnabled,
  );
  const groups = useWorkspaceStore((s) => s.groups);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const activeTerminalId = useWorkspaceStore((s) => s.activeTerminalId);
  const activeGroupFilter = useWorkspaceStore((s) => s.activeGroupFilter);
  const projectRoot = useWorkspaceStore((s) => s.projectRoot);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const [healthOpen, setHealthOpen] = useState(false);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeTerminal = activeTab?.terminals.find((terminal) => terminal.paneId === activeTab.activePaneId);
  const activeSession=authoritativeSessionView(activeTerminal?.sessionStateV2);
  const activeStatus = activeTerminal?.status ?? (activeTerminalId ? "running" : "idle");
  const statusColor = processStatusColor(activeStatus);
  const tabCount = tabs.length;
  const groupCount = groups.length;
  // Count only LIVE ptys. Stale/failed records linger in tab.terminals after a
  // failed reconnect (no cleanup), so counting the raw length inflated the badge
  // with ghost sessions. Restrict to running/reconnected = sessions a PTY backs.
  const terminalCount = tabs.reduce(
    (count, tab) =>
      count +
      tab.terminals.filter((t) => t.status === "running" || t.status === "reconnected").length,
    0,
  );
  const recoveryCounts = tabs.reduce(
    (counts, tab) => {
      for (const terminal of tab.terminals) {
        if (terminal.status === "reconnected") counts.reconnected += 1;
        if (terminal.status === "stale") counts.stale += 1;
        if (terminal.status === "failed") counts.failed += 1;
        if (terminal.status === "exited") counts.exited += 1;
      }
      return counts;
    },
    { reconnected: 0, stale: 0, failed: 0, exited: 0 },
  );
  const recoveryItems = [
    recoveryCounts.reconnected > 0 ? `${recoveryCounts.reconnected} reconnected` : null,
    recoveryCounts.stale > 0 ? `${recoveryCounts.stale} stale` : null,
    recoveryCounts.failed > 0 ? `${recoveryCounts.failed} failed` : null,
    recoveryCounts.exited > 0 ? `${recoveryCounts.exited} exited` : null,
  ].filter(Boolean);
  const recoveryTotal = recoveryCounts.reconnected + recoveryCounts.stale + recoveryCounts.failed + recoveryCounts.exited;
  const recoveryText = recoveryItems.join(" · ");
  // The same facts in plain words (approved 17 Nov): one line, and it speaks up only when there is something to do.
  const stoppedTab = tabs.find((tab) => tab.terminals.some((t) => t.status === "failed" || t.status === "stale"));
  const selectedProjectName = projectNameFor(activeGroupFilter, groups);
  const selectedProjectRoot = projectRootFor(activeGroupFilter, groups, activeTab) ?? projectRoot;
  const selectedProjectCount = projectSessionCount(activeGroupFilter, tabs);

  // Agents installed for this user but not yet reporting to TermFleet.
  const [agentConnect, setAgentConnect] = useState<AgentConnectSummary | null>(null);
  const [agentConnectMessage, setAgentConnectMessage] = useState("");
  const [agentConnectBusy, setAgentConnectBusy] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    let cancelled = false;
    void runAgentConnect(true)
      .then((summary) => {
        if (!cancelled) setAgentConnect(summary);
      })
      .catch(() => undefined);
    const connect = () => {
      setAgentConnectBusy(true);
      void runAgentConnect(false)
        .then((summary) => {
          if (cancelled) return;
          setAgentConnect(summary);
          setAgentConnectMessage(agentConnectResultText(summary));
        })
        .catch((error) => {
          if (!cancelled) setAgentConnectMessage(String(error));
        })
        .finally(() => {
          if (!cancelled) setAgentConnectBusy(false);
        });
    };
    window.addEventListener(CONNECT_AGENTS_EVENT, connect);
    return () => {
      cancelled = true;
      window.removeEventListener(CONNECT_AGENTS_EVENT, connect);
    };
  }, []);
  const agentsToConnect = agentsNeedingConnection(agentConnect);

  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    let cancelled = false;
    const refresh = () => {
      void invoke<SystemPressureSnapshot>("system_pressure_snapshot")
        .then((snapshot) => {
          if (cancelled) return;
          const summary = classifySystemPressure(snapshot);
          setSystemPressure(summary.severity === "normal" ? null : summary);
        })
        .catch(() => {
          if (!cancelled) setSystemPressure(null);
        });
    };
    refresh();
    const interval = window.setInterval(refresh, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  const lifecycleText = activeSession
    ? activeSession.lifecycle === "finished"
      ? "Completed"
      : activeSession.lifecycle === "unknown"
        ? "Status unavailable"
        : activeSession.lifecycle
    : "";
  const ptyText = activeStatus === "idle" ? "pty idle" : `pty ${activeStatus}`;
  const sessionsTitle = [
    `${selectedProjectCount} of ${tabCount} sessions in ${selectedProjectName}`,
    selectedProjectRoot ? pathTail(selectedProjectRoot) : null,
    groupCount > 0 ? `${groupCount} ${groupCount === 1 ? "group" : "groups"}` : null,
    activeTab ? `Active: ${activeTab.title}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const health = healthItems({
    running: terminalCount - recoveryCounts.reconnected,
    reconnected: recoveryCounts.reconnected,
    stopped: recoveryCounts.failed + recoveryCounts.stale,
    ended: recoveryCounts.exited,
    busy: systemPressure?.severity === "high",
  });
  const line = healthLine(health);
  const showStopped = () => {
    if (stoppedTab) setActiveTab(stoppedTab.id);
    setHealthOpen(false);
  };
  const technicalText = [
    recoveryTotal > 0 ? `Recovery states: ${recoveryText}` : null,
    systemPressure ? `System pressure ${systemPressure.severity}: ${systemPressure.title}` : null,
    `${activeTerminal?.lastError ?? `PTY ${activeStatus}`} · ${terminalCount} live terminal ${terminalCount === 1 ? "process" : "processes"}`,
    sessionsTitle,
  ].filter(Boolean);

  return (
    <div style={{ ...styles.bar, position: "relative" }} className="status-bar-quiet">
      <div style={styles.left} aria-hidden={activeTab ? undefined : true}>
        {activeTab && <span className="sr-only">{activeTab.title}</span>}
      </div>

      {healthOpen && (
        <div className="status-health-pop" role="dialog" aria-label="How things are running" data-testid="statusbar-health-list">
          <h4>How things are running</h4>
          <ul>
            {health.length === 0 && <li><i aria-hidden="true" /><span>No terminals are open.</span></li>}
            {health.map((item) => (
              <li key={item.key} className={item.attention ? "attention" : undefined}>
                <i aria-hidden="true" />
                <span>
                  {item.text}
                  {item.action && (
                    <>
                      {" "}
                      <button type="button" className="status-health-action" onClick={showStopped}>
                        {item.action.label}
                      </button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <details className="status-health-technical">
            <summary>Technical details</summary>
            {technicalText.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </details>
        </div>
      )}

      <div style={styles.right}>
        <button
          type="button"
          className={`status-health${line.attention ? " attention" : ""}${healthOpen ? " open" : ""}`}
          data-testid="statusbar-health"
          aria-expanded={healthOpen}
          onClick={() => setHealthOpen((open) => !open)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setHealthOpen(false);
          }}
        >
          <i aria-hidden="true" />
          <span>{line.text}</span>
          {line.action && <u>{line.action.label}</u>}
        </button>
        {/* The technical signs stay for screen readers and checks; the eye reads the one plain line. */}
        <span className="status-bar-technical">
        {activeSession && <span style={styles.chip} title={activeSession.reason ? `${lifecycleText}: ${activeSession.reason}` : lifecycleText} data-testid="session-authority-status">
          <span style={{ ...styles.dot, boxShadow: "inset 0 0 0 1px var(--text-tertiary)" }} aria-hidden="true" />
          <span className="sr-only">{lifecycleText}</span>
        </span>}
        {recoveryTotal > 0 && (
          <span
            style={styles.chip}
            title={`Recovery states: ${recoveryText}`}
            data-testid="statusbar-recovery-summary"
          >
            <Activity size={12} strokeWidth={1.8} color={recoveryCounts.failed > 0 ? "var(--state-failed)" : "var(--text-tertiary)"} style={styles.icon} />
            <span className="sr-only">{recoveryText}</span>
          </span>
        )}
        {systemPressure && (
          <span
            style={styles.chip}
            title={systemPressure.title}
            data-testid="statusbar-system-pressure"
            data-severity={systemPressure.severity}
          >
            <Gauge
              size={12}
              strokeWidth={1.8}
              color={systemPressure.severity === "high" ? "var(--state-failed)" : "var(--text-tertiary)"}
              style={styles.icon}
            />
            <span className="sr-only">{systemPressure.label}</span>
          </span>
        )}
        {(agentsToConnect.length > 0 || agentConnectMessage) && (
          <button
            type="button"
            data-testid="connect-agents-trigger"
            aria-label={
              agentConnectBusy
                ? "Connecting agents…"
                : agentsToConnect.length > 0
                  ? "Connect agents"
                  : "Agents connected"
            }
            title={
              agentConnectMessage ||
              "Connect agents: let Claude Code, Codex, and OpenCode report their task and Running/Waiting/Idle state"
            }
            style={{ ...styles.chip, position: "relative", border: 0, cursor: "pointer", fontFamily: "var(--font-ui)" }}
            disabled={agentConnectBusy}
            onClick={() => {
              if (agentsToConnect.length > 0) window.dispatchEvent(new Event(CONNECT_AGENTS_EVENT));
              else setAgentConnectMessage("");
            }}
          >
            <Bot size={13} strokeWidth={1.8} color={agentsToConnect.length > 0 ? "var(--accent-fill)" : "var(--text-tertiary)"} style={styles.icon} />
            <span className="sr-only">
              {agentConnectBusy
                ? "Connecting agents…"
                : agentsToConnect.length > 0
                  ? "Connect agents"
                  : "Agents connected"}
            </span>
          </button>
        )}
        {workstreamQuestEnabled && <button
          type="button"
          data-testid="gamification-status-trigger"
          aria-label="Open Workstream Quest"
          title="Workstream quest"
          style={{ ...styles.chip, border: 0, cursor: "pointer", fontFamily: "var(--font-ui)" }}
          onClick={() => window.dispatchEvent(new Event(OPEN_WORKSTREAM_QUEST_EVENT))}
        >
          <CirclePlay size={13} strokeWidth={1.8} color="var(--text-tertiary)" style={styles.icon} />
          <span className="sr-only">Workstream quest</span>
        </button>}
        <span style={styles.chip} title={`${activeTerminal?.lastError ?? `PTY ${activeStatus}`} · ${terminalCount} live terminal ${terminalCount === 1 ? "process" : "processes"}`}>
          <span
            style={{
              ...styles.dot,
              background: statusColor,
            }}
            aria-hidden="true"
          />
          <span className="sr-only">{ptyText}</span>
          <span style={styles.mono}>
            {terminalCount}
            <span className="sr-only"> {terminalCount === 1 ? "pty" : "ptys"}</span>
          </span>
        </span>
        <span style={styles.chip} title={sessionsTitle}>
          <span style={styles.mono}>
            {selectedProjectCount}/{tabCount}
            <span className="sr-only"> sessions</span>
          </span>
        </span>
        </span>
      </div>
    </div>
  );
}
