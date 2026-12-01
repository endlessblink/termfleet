import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('T-006: map card context menu supports manual Rename and CanvasNodeView keeps 2-4 word task subtitle', () => {
  const menu = fs.readFileSync(path.join(process.cwd(), 'src/components/MagicCanvasContextMenu.tsx'), 'utf8');
  const nodeView = fs.readFileSync(path.join(process.cwd(), 'src/components/CanvasNodeView.tsx'), 'utf8');
  const sideMenus = fs.readFileSync(path.join(process.cwd(), 'src/components/WorkbenchSidebarMenus.tsx'), 'utf8');

  assert.match(menu, /aria-label="Rename terminal"/);
  assert.match(menu, /renameCanvasNode/);
  assert.match(nodeView, /canvas-terminal-task-subtitle/);
  assert.match(sideMenus, /renameCanvasNode\(linkedNode\.id,\s*trimmed\)/);
});

test('T-007: terminalTopic recognizes AGY prompts/thoughts and CanvasNodeView displays inferred 2-4 word topics', () => {
  const topicSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/terminalTopic.ts'), 'utf8');
  const nodeView = fs.readFileSync(path.join(process.cwd(), 'src/components/CanvasNodeView.tsx'), 'utf8');

  assert.match(topicSrc, /extractScreenPromptCandidate/);
  assert.match(topicSrc, /Thought for/);
  assert.match(nodeView, /\{topicKnown && \(/);
  assert.doesNotMatch(nodeView, /\{!topic\.inferred && topic\.source!=='missing'/);
});

test('T-008: sidebar project group headers open context menu with Move up/down reordering', () => {
  const sideMap = fs.readFileSync(path.join(process.cwd(), 'src/components/WorkbenchSidebarMap.tsx'), 'utf8');
  const sideMenus = fs.readFileSync(path.join(process.cwd(), 'src/components/WorkbenchSidebarMenus.tsx'), 'utf8');

  assert.match(sideMap, /onOpenProjectMenu\(event,\s*group\)/);
  assert.match(sideMenus, /Move up/);
  assert.match(sideMenus, /Move down/);
  assert.match(sideMenus, /reorderSidebarGroups/);
});

test('T-009: pendingApprovals uses live screen truth (<1s pop-up, instant clear) and supports AGY prompts', () => {
  const pendingSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/pendingApprovals.ts'), 'utf8');
  const approveSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/approveAll.ts'), 'utf8');

  assert.match(pendingSrc, /approvalPromptOnScreen\(screenText\)/);
  assert.match(pendingSrc, /screenAttention === "running"/);
  assert.match(approveSrc, /agy-permission/);
});

test('T-010: double-click terminal card header expands full-screen and restores viewport via Esc or Back to map', () => {
  const canvas = fs.readFileSync(path.join(process.cwd(), 'src/components/MagicCanvas.tsx'), 'utf8');
  const nodeView = fs.readFileSync(path.join(process.cwd(), 'src/components/CanvasNodeView.tsx'), 'utf8');

  assert.match(canvas, /canvas-maximized-terminal-overlay/);
  assert.match(canvas, /canvas-exit-maximize-button/);
  assert.match(canvas, /preMaximizeViewportRef/);
  assert.match(nodeView, /onToggleMaximize\?\.\(node\)/);
  assert.match(nodeView, /!isMaximized/);
});

test('T-011: resolveTerminalOrigin and map/sidebar badges distinguish bot and agent-opened terminals', () => {
  const originSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/terminalOrigin.ts'), 'utf8');
  const nodeView = fs.readFileSync(path.join(process.cwd(), 'src/components/CanvasNodeView.tsx'), 'utf8');
  const sideMap = fs.readFileSync(path.join(process.cwd(), 'src/components/WorkbenchSidebarMap.tsx'), 'utf8');

  assert.match(originSrc, /kind:\s*"bot"/);
  assert.match(originSrc, /kind:\s*"agent"/);
  assert.match(nodeView, /canvas-terminal-origin-zoom-badge/);
  assert.match(nodeView, /resolveTerminalOrigin\(linkedTab\)/);
  assert.match(sideMap, /resolveTerminalOrigin\(linkedTab\)/);
});

test('T-012: maximized terminal overlay supports SplitPaneLayout with primary pane pinning and 1+N zoomed-out badge', () => {
  const canvas = fs.readFileSync(path.join(process.cwd(), 'src/components/MagicCanvas.tsx'), 'utf8');
  const nodeView = fs.readFileSync(path.join(process.cwd(), 'src/components/CanvasNodeView.tsx'), 'utf8');

  assert.match(canvas, /<SplitPaneLayout\s+tab=\{maximizedTab\}/);
  assert.match(canvas, /canvas-maximized-split-right/);
  assert.match(canvas, /canvas-maximized-split-down/);
  assert.match(canvas, /linkedTerminalPaneId:\s*primaryPaneId/);
  assert.match(nodeView, /canvas-terminal-split-badge/);
});

test('T-013..T-016: TermControl optimistic send, concrete progress, hierarchy preservation, and compact pills', () => {
  const appHtml = fs.readFileSync(path.join(process.cwd(), 'termcontrol/app/index.html'), 'utf8');
  const botRun = fs.readFileSync(path.join(process.cwd(), 'termcontrol/bridge/bot-run.mjs'), 'utf8');
  const reportRows = fs.readFileSync(path.join(process.cwd(), 'termcontrol/app/report-rows.mjs'), 'utf8');
  const bots = fs.readFileSync(path.join(process.cwd(), 'termcontrol/bridge/bots.mjs'), 'utf8');

  assert.match(appHtml, /paintPendingNow\(\)/);
  assert.match(botRun, /Reading \$\{baseName\}/);
  assert.match(botRun, /Editing \$\{baseName\}/);
  assert.doesNotMatch(reportRows, /if \(plainCount >= 3\) return null;/);
  assert.doesNotMatch(bots, /reported\.report\.missing\.filter/);
  assert.match(appHtml, /#main \.bot-feed \.bot-q-opts:not\(:has\(\.bot-q-thumb\)\)\{display:flex;flex-wrap:wrap;gap:8px/);
});

test('Map project strip Option A: single slim non-wrapping row with hide/show toggle persisted in localStorage', () => {
  const canvas = fs.readFileSync(path.join(process.cwd(), 'src/components/MagicCanvas.tsx'), 'utf8');
  const styles = fs.readFileSync(path.join(process.cwd(), 'src/components/magicCanvasStyles.ts'), 'utf8');

  assert.match(canvas, /map-project-strip-hide/);
  assert.match(canvas, /map-project-strip-toggle/);
  assert.match(canvas, /termfleet\.mapProjectStripHidden/);
  assert.match(styles, /flexWrap:\s*"nowrap"/);
});

test('Nested git repo cd (e.g. ai-development -> master-plan) moves tab into its own project', () => {
  const reconcileSrc = fs.readFileSync(path.join(process.cwd(), 'src/stores/workspaceProjectReconcile.ts'), 'utf8');
  assert.match(reconcileSrc, /enteredNestedRepo/);
  assert.match(reconcileSrc, /liveGitRoot !== ownedFolder/);
});

test('terminalTopic skips trivial ack prompts like "yes do that" and falls back to Thought phase', () => {
  const topicSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/terminalTopic.ts'), 'utf8');
  assert.match(topicSrc, /TRIVIAL_ACK_PROMPT/);
  assert.match(topicSrc, /yes do that/);
});

test('Sidebar map row renders visible plain-language 2nd line outside sr-only', () => {
  const sideMap = fs.readFileSync(path.join(process.cwd(), 'src/components/WorkbenchSidebarMap.tsx'), 'utf8');
  assert.match(sideMap, /sidebar-map-node-plain-summary/);
});

test('statusPollLoop reads daemon_snapshot_session/grid_screen_text for unmounted map terminals', () => {
  const pollSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/statusPollLoop.ts'), 'utf8');
  assert.match(pollSrc, /readDaemonScreenText/);
  assert.match(pollSrc, /daemon_clean_screen_text/);
  assert.match(pollSrc, /daemon_snapshot_session/);
});

test('contextualizeTopicSummary normalizes typos and synthesizes contextual title + subtitle', () => {
  const ctxSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/contextualTopic.ts'), 'utf8');
  const sideMap = fs.readFileSync(path.join(process.cwd(), 'src/components/WorkbenchSidebarMap.tsx'), 'utf8');
  assert.match(ctxSrc, /normalizePromptTypos/);
  assert.match(ctxSrc, /contextualizeTopicSummary/);
  assert.match(sideMap, /contextualizeTopicSummary/);
});
