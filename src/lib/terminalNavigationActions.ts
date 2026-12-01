import { useWorkspaceStore } from '../stores/workspace';
import { READABLE_TERMINAL_ZOOM, snapTerminalPixel } from '../components/magicCanvasHelpers';
import {
  RecentTerminalCycle,
  adjacentTerminalInList,
  groupJumpTarget,
  orderedMapTerminalBuckets,
  sortedGroupNodeOrder,
  terminalAttentionTargets,
} from './terminalNavigation';

// One controller per window; persisted focus times remain shared workspace data.
export const recentTerminalCycle = new RecentTerminalCycle();
let focusRequestGeneration = 0;

function findTerminalInputForPane(paneId?: string, terminalId?: string): HTMLElement | null {
  if (terminalId) {
    const bySession = document.querySelector<HTMLElement>(
      `.terminal-canvas-input[data-terminal-session-id="${CSS.escape(terminalId)}"]`,
    );
    if (bySession) return bySession;
  }
  if (paneId) {
    const elements = Array.from(document.querySelectorAll<HTMLElement>('.terminal-block-shell[data-pane-id]'));
    const root = elements.find((element) => element.dataset.paneId === paneId);
    const input = root?.querySelector<HTMLElement>('textarea, input') ?? null;
    if (input) return input;
  }
  return null;
}

export function focusTerminal(tabId: string, paneId?: string) {
  const store = useWorkspaceStore.getState();
  const targetTab = store.tabs.find((tab) => tab.id === tabId);
  if (!targetTab) return;
  const targetPaneId = paneId ?? targetTab.activePaneId;
  const targetPane = targetTab.terminals.find((pane) => pane.paneId === targetPaneId) ?? targetTab.terminals[0];
  store.setActiveTab(tabId);
  if (targetPaneId) store.setActivePane(tabId, targetPaneId);
  if (targetPane?.id) store.setActiveTerminal(targetPane.id);
  const node = store.canvasState.nodes.find((candidate) => candidate.terminalTabId === tabId);
  if (node && store.workspaceUiState.workspaceMode === 'canvas') {
    store.selectCanvasNode(node.id);
    const zoom = Math.max(store.canvasState.viewport.zoom || 1, READABLE_TERMINAL_ZOOM);
    const shellRect = document.querySelector<HTMLElement>('[data-magic-canvas-shell]')?.getBoundingClientRect();
    const width = shellRect?.width || window.innerWidth;
    const height = shellRect?.height || window.innerHeight;
    const nextX = width / 2 - (node.x + node.width / 2) * zoom;
    const nextY = height / 2 - (node.y + node.height / 2) * zoom;
    store.updateCanvasViewport(
      {
        x: snapTerminalPixel(nextX, node.type, zoom),
        y: snapTerminalPixel(nextY, node.type, zoom),
        zoom,
      },
      'header-focus',
    );
  }
  const generation = ++focusRequestGeneration;
  let attempts = 0;
  const focusWhenMounted = () => {
    if (generation !== focusRequestGeneration) return;
    const latestTab = useWorkspaceStore.getState().tabs.find((tab) => tab.id === tabId);
    const latestPane = latestTab?.terminals.find((pane) => pane.paneId === (paneId ?? latestTab.activePaneId)) ?? latestTab?.terminals[0];
    const input = findTerminalInputForPane(latestPane?.paneId, latestPane?.id);
    if (input) {
      input.focus({ preventScroll: true });
      return;
    }
    if (attempts < 90) {
      attempts += 1;
      requestAnimationFrame(focusWhenMounted);
    }
  };
  requestAnimationFrame(focusWhenMounted);
}
export function cycleRecentTerminal(direction: 1|-1) {
 const store=useWorkspaceStore.getState();
 const id=recentTerminalCycle.next(store.tabs,store.activeTabId,direction);
 if (id) focusTerminal(id);
}
export function focusNextAttentionTerminal() {
 const store=useWorkspaceStore.getState();
 const targets=terminalAttentionTargets(store.tabs);
 if (!targets.length) return false;
 const index=targets.findIndex(target=>target.tabId===store.activeTabId && target.paneId===store.tabs.find(tab=>tab.id===store.activeTabId)?.activePaneId);
 const target=targets[(index+1)%targets.length];
 focusTerminal(target.tabId,target.paneId);
 // Only an explicit attention navigation acknowledges a completion. Waiting stays
 // outstanding until its provider reports resolution; no auto-focus or auto-ack.
 if (target.kind==='completed') {
  const tab=useWorkspaceStore.getState().tabs.find(tab=>tab.id===target.tabId);
  if (tab) store.updateTab(tab.id,{terminals:tab.terminals.map(pane=>pane.paneId===target.paneId?{...pane,reviewedCompletionAt:target.eventAt,reviewedCompletionSessionId:target.sessionId}:pane)});
 }
 return true;
}

const groupSortModes = new Map<string, "recent" | "name">();

function currentOrderedBuckets() {
 const store = useWorkspaceStore.getState();
 return orderedMapTerminalBuckets(
  store.canvasState.nodes,
  store.tabs,
  store.groups,
  store.workspaceUiState.canvasSidebarManualOrder,
  store.workspaceUiState.canvasSidebarGroupOrder,
 );
}

export function focusListTerminal(direction: 1 | -1): boolean {
 const store = useWorkspaceStore.getState();
 const { flatTabIds } = currentOrderedBuckets();
 const targetTabId = adjacentTerminalInList(flatTabIds, store.activeTabId, direction);
 if (!targetTabId) return false;
 focusTerminal(targetTabId);
 return true;
}

export function focusGroupByIndex(groupIndex0Based: number): boolean {
 const store = useWorkspaceStore.getState();
 const { buckets } = currentOrderedBuckets();
 const targetTabId = groupJumpTarget(buckets, groupIndex0Based, store.activeTabId, store.groups);
 if (!targetTabId) return false;
 focusTerminal(targetTabId);
 return true;
}

export function moveActiveTerminalInGroup(direction: 1 | -1): boolean {
 const store = useWorkspaceStore.getState();
 const activeTabId = store.activeTabId;
 if (!activeTabId) return false;
 const { buckets } = currentOrderedBuckets();
 const bucket = buckets.find((candidate) => candidate.tabIds.includes(activeTabId));
 if (!bucket || bucket.nodeIds.length < 2) return false;
 const idx = bucket.tabIds.indexOf(activeTabId);
 const targetIdx = idx + direction;
 if (targetIdx < 0 || targetIdx >= bucket.nodeIds.length) return false;
 store.reorderCanvasSidebarNodes(
  bucket.nodeIds[idx],
  bucket.nodeIds[targetIdx],
  direction === -1 ? "before" : "after",
 );
 return true;
}

export function cycleSortActiveGroup(): "recent" | "name" | null {
 const store = useWorkspaceStore.getState();
 const activeTab = store.tabs.find((tab) => tab.id === store.activeTabId);
 const groupKey = activeTab?.groupId ?? "__unassigned__";
 const nextMode: "recent" | "name" = groupSortModes.get(groupKey) === "recent" ? "name" : "recent";
 groupSortModes.set(groupKey, nextMode);
 const nextOrder = sortedGroupNodeOrder(
  store.canvasState.nodes,
  store.tabs,
  store.workspaceUiState.canvasSidebarManualOrder,
  groupKey,
  nextMode,
 );
 store.updateWorkspaceUiState({
  canvasSidebarSortMode: "project",
  canvasSidebarManualOrder: nextOrder,
 });
 return nextMode;
}
