import { IDENTITY_COLORS } from "../lib/tokens";
import type { Tab, TerminalState } from "../lib/types";

const GROUP_COLORS = IDENTITY_COLORS;

export function terminal100SoakWorkspace() {
  const now = Date.now();
  const terminals = Array.from({ length: 100 }, (_, index) => {
    const suffix = String(index + 1).padStart(3, "0");
    const paneId = `terminal-100-soak-pane-${suffix}`;
    const terminalId = `terminal-100-soak-pty-${suffix}`;
    return {
      id: terminalId,
        paneId,
        cols: 100,
        rows: 30,
        status: "running" as const,
        currentActivity: "Generating controlled terminal load",
        activityUpdatedAt: now,
        statusSummaryUpdatedAt: now,
        statusSummarySource: "process" as const,
        lastStatusAt: now,
    } satisfies TerminalState;
  });
  const splitLayout = (start: number, count: number): Tab["splitLayout"] => {
    if (count === 1) return { id: terminals[start].paneId, type: "terminal", cwd: "/tmp" };
    const leftCount = Math.floor(count / 2);
    return {
      id: `terminal-100-soak-split-${start}-${count}`,
      type: "split",
      direction: count % 2 === 0 ? "horizontal" : "vertical",
      sizes: [leftCount / count * 100, (count - leftCount) / count * 100],
      children: [splitLayout(start, leftCount), splitLayout(start + leftCount, count - leftCount)],
    };
  };
  const tabId = "terminal-100-soak-tab";
  const tabs = [{
    id: tabId,
    title: "100-terminal soak",
    emoji: "▣",
    color: GROUP_COLORS[0],
    groupId: "terminal-100-soak-group",
    initialCwd: "/tmp",
    workstream: {
      kind: "terminal" as const,
      mission: "Measuring 100 live terminal responsiveness",
      status: "running" as const,
      createdAt: now,
    },
    terminals,
    splitLayout: splitLayout(0, terminals.length),
    activePaneId: terminals[0].paneId,
  } satisfies Tab];

  return {
    tabs,
    groups: [{
      id: "terminal-100-soak-group",
      name: "100-terminal soak",
      color: GROUP_COLORS[0],
      emoji: "▣",
      projectRoot: "/tmp",
      lastActiveTabId: tabs[0].id,
    }],
    activeTabId: tabs[0].id,
    activeGroupId: "terminal-100-soak-group",
    activeGroupFilter: "terminal-100-soak-group",
    projectRoot: "/tmp",
    workspaceUiState: {
      workspaceMode: "canvas" as const,
      terminalRendererMode: "canvas2d" as const,
      primarySidebarCollapsed: true,
      terminalSidebarCollapsed: true,
      canvasSidebarCollapsed: true,
    },
  };
}

