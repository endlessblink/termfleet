import { authoritativeSessionView, pendingSessionQuestionView } from "./sessionStateAdapter";
import { projectBucketsByManualOrder } from "./mapNodeOrdering";
import type { CanvasNode, Group, Tab } from './types';

/** Operator focus only. Unknown history keeps its existing relative order. */
export function recentTerminalIds(tabs: Tab[]): string[] {
  return tabs.map((tab, index) => ({tab,index}))
    .sort((a,b) => (b.tab.lastUsedAt ?? 0)-(a.tab.lastUsedAt ?? 0) || a.index-b.index)
    .map(({tab})=>tab.id);
}

/** Keep one snapshot while modifiers are held; focusing a result must not reorder it. */
export class RecentTerminalCycle {
  private ids: string[] = [];
  reset() { this.ids=[]; }
  next(tabs: Tab[], activeId: string | null, direction: 1 | -1): string | null {
    const live = new Set(tabs.map(tab=>tab.id));
    if (!this.ids.length) {
      this.ids=recentTerminalIds(tabs);
      // Include the currently open card first even if it has no recorded history.
      if (activeId && live.has(activeId)) this.ids=[activeId,...this.ids.filter(id=>id!==activeId)];
    }
    this.ids=this.ids.filter(id=>live.has(id));
    if (!this.ids.length) return null;
    const index=this.ids.indexOf(activeId ?? '');
    return this.ids[(index < 0 ? 0 : index+direction+this.ids.length)%this.ids.length];
  }
}

export interface TerminalAttentionTarget {
  tabId: string; paneId: string; kind: 'approval'|'waiting'|'completed'; eventAt: number; sessionId?: string;
}
/** Only reported status/completion qualifies. Silence and terminal output never do. */
export function terminalAttentionTargets(tabs: Tab[]): TerminalAttentionTarget[] {
  return tabs.flatMap(tab=>tab.terminals.flatMap(pane=>{
    const view=authoritativeSessionView(pane.sessionStateV2) ?? pendingSessionQuestionView(pane.sessionStateV2,
      {paneId:pane.paneId,sessionId:pane.providerSessionId ?? pane.statusSummary?.sessionId});
    if(view) {
      const eventAt=view.completion?.at ?? pane.sessionStateV2?.lastEventAt ?? 0;
      const kind:TerminalAttentionTarget['kind']|null=view.lifecycle==='waiting' ? view.question?.reason==='approval' ? 'approval':'waiting' :
        view.lifecycle==='finished' && eventAt && (pane.reviewedCompletionSessionId!==view.identity.sessionId || (pane.reviewedCompletionAt ?? 0)<eventAt) ? 'completed':null;
      return kind ? [{tabId:tab.id,paneId:pane.paneId,kind,eventAt,sessionId:view.identity.sessionId}]:[];
    }
    const summary=pane.statusSummary;
    if (pane.status==='exited'||pane.status==='failed'||!summary || summary.confidence!=='high') return [];
    const eventAt=summary.completedAt && (summary.status==='idle'||summary.status==='done') ? summary.completedAt : summary.updatedAt ?? 0;
    if (!eventAt) return [];
    const kind: TerminalAttentionTarget['kind'] | null = summary.status==='waiting'||summary.status==='blocked' ? summary.waitingReason==='approval' ? 'approval' : 'waiting'
      : (summary.completedAt || summary.completedByCommand) && (summary.status==='idle'||summary.status==='done') &&
        (pane.reviewedCompletionSessionId !== summary.sessionId || (pane.reviewedCompletionAt ?? 0)<eventAt) ? 'completed' : null;
    return kind ? [{tabId:tab.id,paneId:pane.paneId,kind,eventAt,sessionId:summary.sessionId}] : [];
  })).sort((a,b)=>({approval:0,waiting:1,completed:2}[a.kind]-{approval:0,waiting:1,completed:2}[b.kind])||a.eventAt-b.eventAt);
}

export interface OrderedTerminalBucket {
  key: string;
  label: string;
  nodeIds: string[];
  tabIds: string[];
}

export function orderedMapTerminalBuckets(
  nodes: CanvasNode[],
  tabs: Tab[],
  groups: Group[],
  manualOrder: string[],
  groupOrder: string[],
): { buckets: OrderedTerminalBucket[]; flatTabIds: string[] } {
  const terminalNodes = nodes.filter((node) => node.type === "terminal" && node.terminalTabId);
  if (terminalNodes.length === 0) {
    return {
      buckets: tabs.length ? [{ key: "__all__", label: "All", nodeIds: [], tabIds: tabs.map((tab) => tab.id) }] : [],
      flatTabIds: tabs.map((tab) => tab.id),
    };
  }
  const rawBuckets = projectBucketsByManualOrder(terminalNodes, tabs, groups, manualOrder, {
    unassignedLabel: "Unassigned",
    groupOrder,
  });
  const buckets: OrderedTerminalBucket[] = rawBuckets
    .map((bucket) => ({
      key: bucket.key,
      label: bucket.label,
      nodeIds: bucket.nodes.map((node) => node.id),
      tabIds: bucket.nodes.map((node) => node.terminalTabId as string),
    }))
    .filter((bucket) => bucket.tabIds.length > 0);
  return {
    buckets,
    flatTabIds: buckets.flatMap((bucket) => bucket.tabIds),
  };
}

export function adjacentTerminalInList(
  flatTabIds: string[],
  activeTabId: string | null,
  direction: 1 | -1,
): string | null {
  if (!flatTabIds.length) return null;
  const idx = activeTabId ? flatTabIds.indexOf(activeTabId) : -1;
  if (idx === -1) return direction === 1 ? flatTabIds[0] : flatTabIds[flatTabIds.length - 1];
  return flatTabIds[(idx + direction + flatTabIds.length) % flatTabIds.length];
}

export function groupJumpTarget(
  buckets: OrderedTerminalBucket[],
  groupIndex0Based: number,
  activeTabId: string | null,
  groups: Group[],
): string | null {
  const bucket = buckets[groupIndex0Based];
  if (!bucket || bucket.tabIds.length === 0) return null;
  const currentIdx = activeTabId ? bucket.tabIds.indexOf(activeTabId) : -1;
  if (currentIdx !== -1) {
    return bucket.tabIds[(currentIdx + 1) % bucket.tabIds.length];
  }
  const group = groups.find((candidate) => candidate.id === bucket.key);
  if (group?.lastActiveTabId && bucket.tabIds.includes(group.lastActiveTabId)) {
    return group.lastActiveTabId;
  }
  return bucket.tabIds[0];
}

export function sortedGroupNodeOrder(
  nodes: CanvasNode[],
  tabs: Tab[],
  manualOrder: string[],
  groupKey: string,
  sortBy: "recent" | "name",
): string[] {
  const terminalNodes = nodes.filter((node) => node.type === "terminal" && node.terminalTabId);
  const nodeIds = terminalNodes.map((node) => node.id);
  const tabsById = new Map(tabs.map((tab) => [tab.id, tab]));
  const nodeById = new Map(terminalNodes.map((node) => [node.id, node]));
  const order = [
    ...manualOrder.filter((id) => nodeIds.includes(id)),
    ...nodeIds.filter((id) => !manualOrder.includes(id)),
  ];
  const groupOf = (node: CanvasNode) => tabsById.get(node.terminalTabId ?? "")?.groupId ?? "__unassigned__";
  const groupNodeIds = order.filter((id) => {
    const node = nodeById.get(id);
    return node && groupOf(node) === groupKey;
  });
  if (groupNodeIds.length < 2) return order;
  const sortedGroupIds = [...groupNodeIds].sort((aId, bId) => {
    const aTab = tabsById.get(nodeById.get(aId)?.terminalTabId ?? "");
    const bTab = tabsById.get(nodeById.get(bId)?.terminalTabId ?? "");
    if (sortBy === "recent") {
      return (bTab?.lastUsedAt ?? 0) - (aTab?.lastUsedAt ?? 0) || aId.localeCompare(bId);
    }
    const aName = (aTab?.topicLabel || aTab?.title || "").toLowerCase();
    const bName = (bTab?.topicLabel || bTab?.title || "").toLowerCase();
    return aName.localeCompare(bName) || aId.localeCompare(bId);
  });
  let cursor = 0;
  return order.map((id) => (groupNodeIds.includes(id) ? sortedGroupIds[cursor++] : id));
}

export function digitShortcutIndex(
  event: Pick<KeyboardEvent, "key"> & { code?: string },
): number | null {
  if (event.code && /^Digit[1-9]$/.test(event.code)) {
    return Number(event.code.slice(5)) - 1;
  }
  if (/^[1-9]$/.test(event.key)) {
    return Number(event.key) - 1;
  }
  return null;
}

export function isTerminalNavigationShortcut(
  event: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey' | 'key'> & { code?: string },
) {
  if (!event.ctrlKey || !event.altKey || event.metaKey) return false;
  if (event.shiftKey) {
    return event.key === 'ArrowUp' || event.key === 'ArrowDown';
  }
  if (['PageDown', 'PageUp', 'Home', 'n', 'N', 'ArrowUp', 'ArrowDown', 's', 'S'].includes(event.key)) {
    return true;
  }
  if (event.code === 'KeyS') return true;
  return digitShortcutIndex(event) !== null;
}
