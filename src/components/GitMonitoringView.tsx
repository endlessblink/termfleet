import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, CaretDown, CaretRight, Check, Circle, CircleNotch, DownloadSimple, GitBranch, Warning } from "@phosphor-icons/react";
import { invoke } from "@tauri-apps/api/core";
import { useWorkspaceStore } from "../stores/workspace";
import { inferAgentWorkstream, summarizeGitMonitoring, type GitMonitorAgent, type GitMonitorGitFacts, type GitMonitorHealth, type GitMonitorProject } from "../lib/gitMonitoring";

const healthCopy: Record<GitMonitorHealth, { label: string; detail: string; color: string }> = {
  "under-control": { label: "No action needed", detail: "Agents are working normally. Nothing needs your attention right now.", color: "var(--state-running)" },
  "decision-ready": { label: "Ready to save", detail: "An agent finished clean work. Review it, then save it into the project.", color: "var(--accent-info)" },
  "agent-help": { label: "Needs your decision", detail: "An agent is blocked. Open the work below to see the question and choose what happens next.", color: "var(--state-waiting)" },
  checking: { label: "Checking project status", detail: "The monitor is confirming the projects before offering decisions.", color: "var(--text-secondary)" },
  empty: { label: "No agent work tracked", detail: "There is no agent work for the monitor to assess yet.", color: "var(--state-idle)" },
};

// What each state means, shown as the legend chip's tooltip ("How to read this").
const healthMeaning: Record<GitMonitorHealth, string> = {
  "under-control": "No action needed means the agent is working normally or no finished clean work is waiting.",
  empty: "No agent work tracked means this monitor has nothing to assess yet; it is not a clean bill of health.",
  "decision-ready": "Ready to save means the work is finished, clean, checked, and conflict-free.",
  "agent-help": "Needs your decision means a blocker or conflict needs a human choice.",
  checking: "Checking means Git facts are not verified yet, so the monitor will not recommend combining.",
};

const legendOrder: GitMonitorHealth[] = ["agent-help", "decision-ready", "checking", "under-control", "empty"];

// Project/agent health -> a plain stroke icon (no filled tile).
function HealthIcon({ health, size = 17 }: { health: GitMonitorHealth; size?: number }) {
  const props = { size, color: healthCopy[health].color, "aria-hidden": true as const };
  const glyph: Record<GitMonitorHealth, ReactNode> = {
    "under-control": <Check {...props} weight="bold" />,
    "decision-ready": <DownloadSimple {...props} weight="bold" />,
    "agent-help": <Warning {...props} weight="bold" />,
    checking: <CircleNotch {...props} weight="bold" />,
    empty: <Circle {...props} weight="regular" />,
  };
  return <span role="img" aria-label={healthCopy[health].label} title={healthCopy[health].label} style={styles.healthIcon}>{glyph[health]}</span>;
}

function StatusPill({ health }: { health: GitMonitorHealth }) {
  return <span style={{ ...styles.statusWord, color: health === "agent-help" ? healthCopy[health].color : "var(--text-tertiary)" }}>{healthCopy[health].label}</span>;
}

function Count({ value, label }: { value: number; label: string }) {
  return <span className="git-monitor-count" style={styles.count} title={`${value} ${label}`}><strong>{value}</strong> {label}</span>;
}

function AgentRow({ agent, onCombine, onOpen, combineRequested }: { agent: GitMonitorAgent; onCombine: (agent: GitMonitorAgent) => void; onOpen: (agent: GitMonitorAgent) => void; combineRequested: boolean }) {
  const agentName = /^terminal$/i.test(agent.tab.title.trim()) ? `${agent.workstream.provider ?? "Agent"} agent` : agent.tab.title;
  const goal = agent.goal === agent.tab.title ? "Working on this project" : agent.goal;
  const next = agent.dirty === true ? "Review this work before saving" : agent.needsAgentHelp ? "Open this work to decide what happens next" : agent.nextAction === "Agent is handling the next step" ? "Nothing needed from you right now" : agent.nextAction;
  return (
    <div className="git-monitor-agent-row" style={styles.agentRow} data-testid="git-monitor-agent">
      <button type="button" style={styles.agentMain} onClick={() => onOpen(agent)} title={`${goal}\n${agent.progress}\n${agent.why}`}>
        <HealthIcon health={agent.health} size={15} />
        <span style={styles.agentName}>{agentName}</span>
        <span style={styles.goal}>{goal}</span>
        {agent.branch && <span style={styles.branch}><GitBranch size={13} aria-hidden="true" />{agent.branch}</span>}
      </button>
      <div style={styles.agentMeta}>
        <StatusPill health={agent.health} />
        <span>{agent.worktree ? "Separate work area" : "Shared project area"}</span>
        <span>Git: {!agent.gitFactsAvailable ? "still checking" : agent.dirty === true ? "changes found" : "clean"}</span>
        {agent.dirty === true && <span style={{ color: "var(--state-waiting)" }}>Changes waiting to be saved</span>}
        {agent.gitHasConflicts === true && <span style={{ color: "var(--state-waiting)" }}>Needs your decision</span>}
        <span style={styles.nextAction} title={agent.why}>{next}</span>
        <span style={styles.agentActions}>
          {agent.readyToCombine && !combineRequested && <button type="button" style={styles.primaryAction} onClick={() => onCombine(agent)}>Combine this work</button>}
          {agent.readyToCombine && combineRequested && <span style={styles.pendingAction} data-testid="git-monitor-combine-pending">{combineOutcome(agent)}</span>}
          {agent.needsAgentHelp && <button type="button" style={styles.secondaryAction} onClick={() => onOpen(agent)}>Explain and contact agent</button>}
        </span>
      </div>
    </div>
  );
}

export function combineOutcome(agent: GitMonitorAgent) {
  const evidence = `${agent.workstream.outcome ?? ""} ${agent.workstream.lastSummary ?? ""} ${agent.workstream.currentActivity ?? ""}`.toLowerCase();
  if (agent.workstream.status === "failed" || evidence.includes("conflict") || evidence.includes("failed")) return "Agent reported a problem; open the agent for details.";
  if (/(merge|combine|integrat)/.test(evidence) && /(success|pass|green|done|complete)/.test(evidence)) return "The agent reported that the work was combined successfully.";
  if (agent.workstream.phase === "queued" || agent.workstream.phase === "launching" || agent.workstream.status === "running") return "Agent is working on the combination.";
  return "Agent sent an update; open the agent to review it.";
}

function ProjectRow({ project, expanded, narrow, onToggle, onCombine, onOpen, combineRequestedIds }: { project: GitMonitorProject; expanded: boolean; narrow: boolean; onToggle: () => void; onCombine: (agent: GitMonitorAgent) => void; onOpen: (agent: GitMonitorAgent) => void; combineRequestedIds: string[] }) {
  const checkedAgents = project.agents.filter((agent) => agent.gitFactsAvailable);
  const changedAgents = checkedAgents.filter((agent) => agent.dirty === true).length;
  const evidence = project.gitFactsPending > 0
    ? `Git details still checking for ${project.gitFactsPending} agent${project.gitFactsPending === 1 ? "" : "s"}`
    : `${checkedAgents.length} agent${checkedAgents.length === 1 ? "" : "s"} checked · ${changedAgents} with unsaved changes · ${project.branches} branch${project.branches === 1 ? "" : "es"}`;
  const branchNames = Array.from(new Set(project.agents.map((agent) => agent.branch).filter((branch): branch is string => Boolean(branch))));
  const branchLabel = branchNames.length === 0 ? "—" : branchNames.length === 1 ? branchNames[0] : `${branchNames[0]} +${branchNames.length - 1}`;
  const loud = project.health === "agent-help";
  return (
    <section style={styles.project} data-testid="git-monitor-project">
      <button type="button" className="git-monitor-project-header" style={{ ...styles.projectHeader, gridTemplateColumns: narrow ? "28px minmax(0, 1fr) 20px" : styles.projectHeader.gridTemplateColumns }} onClick={onToggle} aria-expanded={expanded} title={`${healthCopy[project.health].label}\nLive Git evidence: ${evidence}\nWhy this status: ${project.why}`}>
        <HealthIcon health={project.health} />
        <span style={styles.projectIdentity}>
          <strong>{project.name}</strong>
          {loud && <span style={styles.loudState}>{healthCopy[project.health].label}</span>}
        </span>
        {!narrow && <span style={styles.branch} title={branchNames.join(", ") || "No branch yet"}><GitBranch size={13} aria-hidden="true" />{branchLabel}</span>}
        {!narrow && <span className="git-monitor-project-counts" style={styles.projectCounts}><Count value={project.agents.length} label="agents" /><Count value={project.worktrees} label="separate areas" />{project.unpublishedChanges > 0 && <span style={{ color: "var(--state-waiting)" }}><Count value={project.unpublishedChanges} label="unfinished" /></span>}</span>}
        <span style={styles.chevron} aria-hidden="true">{expanded ? <CaretDown size={15} /> : <CaretRight size={15} />}</span>
      </button>
      {expanded && <div style={styles.projectWhy}><strong>Why this status:</strong> {project.why} <span style={styles.mono}>· Live Git evidence: {evidence}</span></div>}
      {expanded && <div style={styles.agentList}>{project.agents.map((agent) => <AgentRow key={agent.tab.id} agent={agent} onCombine={onCombine} onOpen={onOpen} combineRequested={combineRequestedIds.includes(agent.tab.id)} />)}</div>}
    </section>
  );
}

export function GitMonitoringView() {
  const tabs = useWorkspaceStore((state) => state.tabs);
  const groups = useWorkspaceStore((state) => state.groups);
  const liveGitRoots = useWorkspaceStore((state) => state.liveGitRoots);
  const setActiveTab = useWorkspaceStore((state) => state.setActiveTab);
  const switchProject = useWorkspaceStore((state) => state.switchProject);
  const setWorkspaceMode = useWorkspaceStore((state) => state.setWorkspaceMode);
  const queueWorkstreamInput = useWorkspaceStore((state) => state.queueWorkstreamInput);
  const [gitFacts, setGitFacts] = useState<Record<string, GitMonitorGitFacts>>({});
  const [expanded, setExpanded] = useState<string[]>([]);
  const [combineRequestedIds, setCombineRequestedIds] = useState<string[]>([]);
  const [narrowViewport, setNarrowViewport] = useState(false);
  const [returnTarget] = useState(() => {
    const state = useWorkspaceStore.getState();
    const activeTab = state.tabs.find((tab) => tab.id === state.activeTabId) ?? null;
    return {
      tabId: state.activeTabId ?? activeTab?.id ?? null,
      groupId: state.activeGroupId ?? activeTab?.groupId ?? null,
      groupFilter: state.activeGroupFilter ?? activeTab?.groupId ?? null,
    };
  });
  const returnToActiveTerminal = () => {
    switchProject(returnTarget.groupId);
    if (returnTarget.tabId) {
      setActiveTab(returnTarget.tabId);
    }
    useWorkspaceStore.setState({
      activeGroupId: returnTarget.groupId,
      activeGroupFilter: returnTarget.groupFilter,
    });
    setWorkspaceMode("split");
  };
  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => setNarrowViewport(media.matches || window.outerWidth <= 760);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    let disposed = false;
    const refresh = async () => {
      const entries = await Promise.all(tabs.filter((tab) => tab.workstream?.kind === "agent" || tab.terminals.some((terminal) => terminal.agentProvider || terminal.statusSummary?.provider)).map(async (tab) => {
        const cwd = tab.workstream?.worktreePath ?? tab.workstream?.cwd ?? tab.initialCwd;
        if (!cwd) return null;
        try {
          const context = await invoke<GitMonitorGitFacts>("workstream_git_context", { cwd });
          return [tab.id, {
            gitRoot: context.gitRoot,
            gitBranch: context.gitBranch,
            gitDirty: context.gitDirty,
            worktreePath: context.worktreePath ?? cwd,
            gitBranchExists: context.gitBranchExists,
            gitHasCommits: context.gitHasCommits,
            gitHasConflicts: context.gitHasConflicts,
          }] as const;
        } catch {
          return null;
        }
      }));
      const validEntries = entries.filter((entry): entry is NonNullable<typeof entry> => entry !== null);
      if (!disposed) setGitFacts(Object.fromEntries(validEntries));
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [tabs]);
  const monitoredTabs = useMemo(() => tabs.map((tab) => {
    const fact = gitFacts[tab.id];
    if (!fact) return tab;
    const terminal = tab.terminals.find((candidate) => candidate.agentProvider || candidate.statusSummary?.provider);
    const inferred = tab.workstream ?? (terminal ? inferAgentWorkstream(tab, { ...liveGitRoots, [terminal.id]: fact.gitRoot ?? liveGitRoots[terminal.id] }) : undefined);
    return inferred ? { ...tab, workstream: { ...inferred, ...fact } } : tab;
  }), [tabs, gitFacts, liveGitRoots]);
  const summary = useMemo(() => summarizeGitMonitoring(monitoredTabs, groups, liveGitRoots, gitFacts), [monitoredTabs, groups, liveGitRoots, gitFacts]);
  const summaryDetail = summary.health === "under-control"
    ? `${summary.agents.length} agent${summary.agents.length === 1 ? "" : "s"} checked; none has finished clean work waiting for your decision.`
    : summary.health === "empty"
      ? "No agent work is being tracked, so there is nothing to assess yet."
      : healthCopy[summary.health].detail;
  const recentCompletions = summary.agents.filter((agent) => agent.workstream.status === "done" || agent.workstream.phase === "complete" || agent.workstream.phase === "reviewed").slice(0, 3);

  const toggle = (id: string) => setExpanded((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const openAgent = (agent: GitMonitorAgent) => setActiveTab(agent.tab.id);
  const contactAgent = (agent: GitMonitorAgent) => {
    if (agent.readyToCombine) {
      setCombineRequestedIds((current) => current.includes(agent.tab.id) ? current : [...current, agent.tab.id]);
    }
    queueWorkstreamInput(agent.tab.id, agent.readyToCombine
      ? "The Git monitor says your work is clean and ready. Please combine this work into the project, check for conflicts, and report whether it succeeded."
      : "The Git monitor says you need help. Please explain the issue in plain language and tell me what decision or action is needed.", { source: "operator", label: agent.readyToCombine ? "Combine this work" : "Agent needs help" });
    setActiveTab(agent.tab.id);
  };

  const legendCounts = legendOrder
    .map((health) => ({ health, count: summary.projects.filter((project) => project.health === health).length }))
    .filter((entry) => entry.count > 0 || entry.health === summary.health);

  const content = (
    <main className={`git-monitor-shell${narrowViewport ? " git-monitor-narrow" : ""}`} style={styles.shell} data-testid="git-monitor-view" aria-label="Git work monitor">
      <header className="git-monitor-hero" style={styles.hero}>
        <button type="button" style={styles.backButton} onClick={returnToActiveTerminal} aria-label="Back to cockpit" title="Back to cockpit">
          <ArrowLeft size={17} />
        </button>
        <h1 style={styles.title} title={`${healthCopy[summary.health].label}. ${summaryDetail}`}>Git work</h1>
        <aside className="git-monitor-guide" style={styles.guide} aria-label="How statuses are decided" data-testid="git-monitor-status-guide" title="How to read this">
          {legendCounts.map(({ health, count }) => (
            <span key={health} style={styles.legendChip} title={healthMeaning[health]}>
              <HealthIcon health={health} size={14} />
              <span style={styles.mono}>{count}</span>
            </span>
          ))}
        </aside>
        <span style={styles.spacer} />
        {!narrowViewport && <small className="git-monitor-hero-counts" style={styles.evidence} title={`${summary.branches} work areas · ${summary.worktrees} separate areas${summary.unpublishedChanges > 0 ? ` · ${summary.unpublishedChanges} unfinished` : ""}`}>Live Git check · {summary.projects.length} project{summary.projects.length === 1 ? "" : "s"} · {summary.agents.length} agent{summary.agents.length === 1 ? "" : "s"}</small>}
      </header>
      {summary.gitFactsPending > 0 && <div style={styles.callout} data-testid="git-monitor-facts-pending" title="The monitor will show combine decisions only after the project facts are confirmed."><CircleNotch size={15} color="var(--text-tertiary)" aria-hidden="true" /><span>Git status is still loading for <span style={styles.mono}>{summary.gitFactsPending}</span> agent{summary.gitFactsPending === 1 ? "" : "s"}.</span></div>}
      {summary.needsAttention > 0 && <div style={styles.callout} data-testid="git-monitor-decision-callout" title="Open the project below to understand the next safe action."><Warning size={15} color="var(--state-waiting)" aria-hidden="true" /><span><span style={styles.mono}>{summary.needsAttention}</span> decision{summary.needsAttention === 1 ? "" : "s"} need your attention.</span></div>}
      <div style={styles.projectList}>{summary.projects.length ? summary.projects.map((project) => <ProjectRow key={project.id} project={project} narrow={narrowViewport} expanded={expanded.includes(project.id)} onToggle={() => toggle(project.id)} onCombine={contactAgent} onOpen={openAgent} combineRequestedIds={combineRequestedIds} />) : <div style={styles.empty} title="When agents start work, each project will appear here with a simple status.">Nothing needs your attention.</div>}</div>
      {recentCompletions.length > 0 && <div style={styles.history} data-testid="git-monitor-history"><Check size={14} color="var(--state-done)" aria-hidden="true" /><span>Recently completed</span><span style={styles.historyItems}>{recentCompletions.map((agent) => agent.tab.title).join(" · ")}</span></div>}
      <footer style={styles.footer}>This view keeps the technical work in the background and brings decisions forward.</footer>
    </main>
  );
  return content;
}

const styles: Record<string, CSSProperties> = {
  shell: { position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "auto", padding: 0, background: "var(--surface-base)", color: "var(--text-primary)", fontFamily: "var(--font-ui)" },
  hero: { display: "flex", alignItems: "center", gap: 12, height: 56, padding: "0 16px 0 12px", borderBottom: "1px solid var(--border-default)", position: "sticky", top: 0, background: "var(--surface-base)", zIndex: 1 },
  backButton: { display: "grid", placeItems: "center", width: 32, height: 32, border: 0, borderRadius: 8, padding: 0, background: "transparent", color: "var(--text-secondary)", cursor: "pointer" },
  title: { margin: 0, fontSize: 16, lineHeight: "20px", fontWeight: 500 },
  guide: { display: "flex", alignItems: "center", gap: 4, marginLeft: 8 },
  legendChip: { display: "inline-flex", alignItems: "center", gap: 6, height: 26, padding: "0 8px", borderRadius: 13, color: "var(--text-secondary)", fontSize: 12, cursor: "default" },
  healthIcon: { display: "inline-grid", placeItems: "center", width: 20, height: 20, flex: "none" },
  spacer: { flex: 1 },
  mono: { fontFamily: "var(--font-mono)", fontSize: 12 },
  evidence: { fontFamily: "var(--font-mono)", color: "var(--text-tertiary)", fontSize: 12, whiteSpace: "nowrap" },
  count: { fontFamily: "var(--font-mono)", color: "var(--text-tertiary)", fontSize: 12, whiteSpace: "nowrap" },
  statusWord: { fontSize: 12 },
  callout: { display: "flex", alignItems: "center", gap: 10, maxWidth: 1080, margin: "0 auto", padding: "10px 16px", borderBottom: "1px solid var(--border-default)", color: "var(--text-secondary)", fontSize: 13 },
  projectList: { maxWidth: 1080, margin: "0 auto", padding: "8px 16px", display: "grid" },
  project: { borderBottom: "1px solid var(--border-default)" },
  projectHeader: { width: "100%", display: "grid", gridTemplateColumns: "28px minmax(0, 1.4fr) minmax(0, 1fr) auto 20px", columnGap: 16, alignItems: "center", padding: "12px 4px", border: 0, background: "transparent", color: "inherit", textAlign: "left", cursor: "pointer", font: "inherit" },
  chevron: { display: "grid", placeItems: "center", color: "var(--text-tertiary)" },
  projectIdentity: { display: "grid", gap: 2, minWidth: 0, fontSize: 14 },
  loudState: { fontSize: 12, color: "var(--state-waiting)" },
  branch: { display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-secondary)" },
  projectCounts: { display: "flex", gap: 12, justifyContent: "flex-end" },
  projectWhy: { padding: "0 4px 10px 48px", color: "var(--text-secondary)", fontSize: 12, lineHeight: 1.5 },
  agentList: { padding: "0 0 8px 44px" },
  agentRow: { display: "grid", gap: 4, padding: "8px 0", borderTop: "1px solid var(--border-default)" },
  agentMain: { display: "grid", gridTemplateColumns: "20px auto minmax(0, 1fr) auto", alignItems: "center", columnGap: 10, border: 0, padding: 0, background: "transparent", color: "inherit", textAlign: "left", cursor: "pointer", font: "inherit", minWidth: 0 },
  agentName: { fontSize: 13, fontWeight: 500, whiteSpace: "nowrap" },
  goal: { fontSize: 13, color: "var(--text-secondary)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 },
  agentMeta: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", paddingLeft: 30, color: "var(--text-tertiary)", fontSize: 12 },
  agentActions: { display: "inline-flex", gap: 8, marginLeft: "auto" },
  nextAction: { color: "var(--text-secondary)", fontSize: 12 },
  pendingAction: { color: "var(--text-secondary)", fontSize: 12 },
  primaryAction: { border: "1px solid var(--btn-primary-border)", borderRadius: 8, height: 28, padding: "0 12px", background: "var(--btn-primary-bg)", color: "var(--btn-primary-fg)", font: "inherit", fontSize: 12, fontWeight: 500, cursor: "pointer" },
  secondaryAction: { border: "1px solid var(--border-default)", borderRadius: 8, height: 28, padding: "0 12px", background: "transparent", color: "var(--text-primary)", font: "inherit", fontSize: 12, fontWeight: 500, cursor: "pointer" },
  empty: { padding: "48px 20px", textAlign: "center", color: "var(--text-tertiary)", fontSize: 13 },
  history: { maxWidth: 1080, margin: "12px auto 0", padding: "0 20px", display: "flex", alignItems: "center", gap: 8, color: "var(--text-secondary)", fontSize: 12 },
  historyItems: { color: "var(--text-tertiary)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 },
  footer: { maxWidth: 1080, margin: "16px auto 24px", padding: "0 20px", color: "var(--text-tertiary)", fontSize: 11 },
};
