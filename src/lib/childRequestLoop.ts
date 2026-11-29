// FEATURE-64: picks up helper-terminal requests that parent agents drop via the
// `termfleet-child` command. Each helper is a plain terminal (not an agent-run
// workstream) placed beside its parent, started right away in the daemon so it
// runs even while its card is off-screen, and marked with the parent link. The
// outcome is written back so the waiting command can report it.
import { checkAgentProvider } from "./agentProviders";
import { checkHandoffFreshness } from "./handoffFreshness";
import {
  childStartupCommand,
  managedChildLaunch,
  verifyManagedChildSession,
  HELPER_TERMINAL_COLOR,
  parseChildRequest,
  planChildLaunch,
  requestIdOf,
  parseRuntimePaneId,
} from "./childTerminals";
import { createScopedChild, parseScopedChildRequest, planScopedChildProjection, type ScopedChildRequest } from './scopedChildCreation';
import { checkpointWorkspaceForOwnerLaunch, createDefaultTab, useWorkspaceStore } from "../stores/workspace";
import {createExclusiveOwnerChild,parseExclusiveOwnerChild,pendingOwnerBinding,pendingOwnerProjectionMatches,planExclusiveOwnerProjection,type ExclusiveOwnerChildRequest} from './exclusiveOwnerChild';
import type { Tab } from "./types";

const POLL_INTERVAL_MS = 1_500;
const DEFAULT_CHILD_SIZE = { width: 1180, height: 720 };
// Loop guard: no more than this many agent-requested terminals per minute overall.
const SPAWN_WINDOW_MS = 60_000;
const MAX_SPAWNS_PER_WINDOW = 6;
let recentLaunches: number[] = [];
let started = false;
let ticking = false;

function hasTauri() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function complete(requestId: string, result: Record<string, unknown>) {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("child_request_complete", {
    requestId,
    result: JSON.stringify({ requestId, completedAt: Date.now(), ...result }),
  }).catch((error) => console.warn("[child-terminals] could not report result:", error));
}

async function handle(raw: string) {
  const owner = parseExclusiveOwnerChild(raw);
  if (owner.kind !== 'legacy') {
    if (owner.kind === 'invalid') {
      const id=requestIdOf(raw);if(id)await complete(id,{ok:false,reason:owner.reason});
    } else await handleExclusiveOwner(owner.request);
    return;
  }
  const scoped = parseScopedChildRequest(raw);
  if (scoped.kind !== 'legacy') {
    if (scoped.kind === 'invalid') {
      const requestId = requestIdOf(raw);
      if (requestId) await complete(requestId, { ok: false, reason: scoped.reason });
    } else await handleScoped(scoped.request);
    return;
  }
  const parsed = parseChildRequest(raw);
  if (!parsed.ok) {
    const requestId = requestIdOf(raw);
    console.warn("[child-terminals] rejected request:", parsed.reason);
    if (requestId) await complete(requestId, { ok: false, reason: parsed.reason });
    return;
  }
  let { request } = parsed;
  if (!request.parentPaneId && request.near) {
    // Started from outside any pane but "for" a project: join that project's row and group.
    const near = request.near;
    const homeTab = useWorkspaceStore
      .getState()
      .tabs.find((tab) => tab.initialCwd && (near === tab.initialCwd || near.startsWith(`${tab.initialCwd}/`)));
    if (homeTab) request = { ...request, parentPaneId: `terminal-${homeTab.id}-${homeTab.activePaneId}` };
  }
  const now = Date.now();
  recentLaunches = recentLaunches.filter((at) => now - at < SPAWN_WINDOW_MS);
  if (recentLaunches.length >= MAX_SPAWNS_PER_WINDOW) {
    await complete(request.requestId, { ok: false, reason: "rate-limited" });
    return;
  }
  recentLaunches.push(now);
  let store = useWorkspaceStore.getState();
  const parentNode = request.parentPaneId
    ? store.canvasState.nodes.find(
        (node) => node.terminalTabId && request.parentPaneId!.startsWith(`terminal-${node.terminalTabId}-`),
      )
    : undefined;
  let plan = planChildLaunch({
    request,
    tabs: store.tabs,
    groups: store.groups,
    nodes: store.canvasState.nodes,
    size: parentNode ? { width: parentNode.width, height: parentNode.height } : DEFAULT_CHILD_SIZE,
  });
  if (!plan.ok) {
    await complete(request.requestId, { ok: false, reason: plan.reason });
    return;
  }
  const availability = await checkAgentProvider(request.provider);
  if (!availability.available) {
    await complete(request.requestId, { ok: false, reason: "provider-unavailable", detail: availability.message });
    return;
  }

  const fence = async () => request.handoff
    ? checkHandoffFreshness(request.handoff,request.provider,request.parentPaneId,
      async path => (await import("@tauri-apps/api/core")).invoke<string>("fs_read_file",{path}),
      async scope => (await import("@tauri-apps/api/core")).invoke<unknown>("agent_status_source_snapshot",{paneId:scope.paneId,provider:scope.provider}))
    : ({ok:true} as const);
  const initialFence = await fence();
  if(!initialFence.ok){await complete(request.requestId,{ok:false,reason:initialFence.reason});return;}
  if(request.version===2){
    const fresh=useWorkspaceStore.getState();
    plan=planChildLaunch({request,tabs:fresh.tabs,groups:fresh.groups,nodes:fresh.canvasState.nodes,size:DEFAULT_CHILD_SIZE});
    if(!plan.ok){await complete(request.requestId,{ok:false,reason:plan.reason});return;}
    store=fresh;
  }
  const cwd = request.cwd ?? plan.parentTab?.initialCwd;
  const predecessor = plan.replaces ? store.tabs.find((candidate) => candidate.id === plan.parentTab?.id) : undefined;
  const predecessorIdentity = predecessor ? handoffProjectionIdentity(predecessor) : undefined;
  let draft = "";
  let earlierText: string | undefined;
  const command = childStartupCommand(request.provider, request.task, request.handoff, request.model, request.effort);
  const managedAgent = !request.handoff ? managedChildLaunch(request.provider, request.task, request.model, request.effort) : null;
  // Opening a helper must not pull the operator away from what they are doing.
  const previousTabId = store.activeTabId;
  const previousTerminalId = store.activeTerminalId;
  const knownTabIds = new Set(store.tabs.map((tab) => tab.id));
  const tabOptions: Partial<Tab> = {
    title: `${plan.link ? "Helper" : "Agent"}: ${request.title ?? request.task}`,
    emoji: "↳",
    color: HELPER_TERMINAL_COLOR,
    initialCwd: cwd,
    // A handover stays in the project (and slot) of the card it replaces, even when
    // the successor's shell starts in another folder.
    projectCwd: request.version===2 ? cwd : predecessor
      ? predecessor.projectCwd ??
        store.canvasState.nodes.find((node) => node.terminalTabId === predecessor.id)?.terminalCwd ??
        predecessor.initialCwd
      : undefined,
    groupId: plan.projectId || plan.parentTab?.groupId,
    launchRequestId: request.version===2 || request.handoff ? request.requestId : undefined,
    childOf: predecessor ? predecessor.childOf : plan.link,
  };
  let after = store;
  let tab: Tab | undefined;
  if(request.handoff || managedAgent) {
    // Keep the reserved target off-store: mounting a card starts an ordinary PTY.
    // Only the verified native receipt below permits publishing this exact identity.
    tab=createDefaultTab(tabOptions);
  } else {
    try{store.addTab(tabOptions,plan.placement,request.version===2?{preserveProjectOwnership:true}:undefined);}catch(error){
      await complete(request.requestId,{ok:false,reason:"project-changed",detail:String(error)});return;
    }
    after=useWorkspaceStore.getState();
    tab=request.version===2
      ? after.tabs.find((candidate) => candidate.launchRequestId===request.requestId)
      : after.tabs.find((candidate) => !knownTabIds.has(candidate.id));
  }
  if (!tab) {
    await complete(request.requestId, { ok: false, reason: "launch-failed" });
    return;
  }
  // Only the new card is placed; every card already on the map stays put.
  if(!request.handoff && !managedAgent)after.updateCanvasNode(`terminal-map-${tab.id}`, plan.placement, "workspace-update");
  // On a handover the card being watched is the one that gets replaced: the new card
  // stays selected in its place so the camera does not jump to some other card.
  if (
    !request.handoff && !managedAgent && previousTabId &&
    previousTabId !== predecessor?.id &&
    after.tabs.some((candidate) => candidate.id === previousTabId)
  ) {
    after.setActiveTab(previousTabId);
    after.setActiveTerminal(previousTerminalId);
  }

  if (predecessor) {
    // Handover: the old session leaves the map but is kept (not killed) under the new card.
    // Save the old chat's text now, while its session is still alive.
    const { plainTerminalText, clipEarlierSessionText } = await import("./plainTerminalText");
    const { invoke: snapshot } = await import("@tauri-apps/api/core");
    const pieces: string[] = [];
    for (const terminal of predecessor.terminals) {
      try {
        pieces.push(plainTerminalText(await snapshot<string>("daemon_snapshot_session", { id: terminal.id })));
      } catch {
        /* nothing to save for a session that is already gone */
      }
    }
    // What the operator was typing but had not sent must not be lost: read it off the
    // screen now and put it, unsent, into the new agent's input box once that is up.
    try {
      const { extractInputDraft } = await import("./handoverDraft");
      const typing = predecessor.terminals.find((terminal) => terminal.paneId === predecessor.activePaneId) ?? predecessor.terminals[0];
      if (typing) draft = extractInputDraft(await snapshot<string>("grid_screen_text", { id: typing.id }));
    } catch {
      /* no screen to read: nothing to carry */
    }
    earlierText = clipEarlierSessionText(pieces.join("\n")) || undefined;
  }
  const childPaneId = `terminal-${tab.id}-${tab.activePaneId}`;
  const childTabId=tab.id;
  // Start it now in the daemon; the card attaches to this same session later.
  // The daemon answers within 700ms, but starting a login shell can take longer:
  // the session still comes up, so asking again for the same id just reuses it.
  const { invoke } = await import("@tauri-apps/api/core");
  // Start at the card's own size. A default 80-column start leaves an agent drawing
  // in the left half of a wide card (a map card never reflows a running agent).
  const cardSize = parentNode ? { width: parentNode.width, height: parentNode.height } : DEFAULT_CHILD_SIZE;
  const cols = Math.max(40, Math.floor((cardSize.width - 80) / 7.9));
  const rows = Math.max(12, Math.floor((cardSize.height - 260) / 17));
  const beforeStartFence = await fence();
  if(!beforeStartFence.ok){await complete(request.requestId,{ok:false,reason:beforeStartFence.reason,...(request.handoff?{childPaneId}: {})});return;}
  if(request.handoff) {
    const projectionMatches=()=>{
      const current=useWorkspaceStore.getState();
      const source=current.tabs.find(candidate=>candidate.id===predecessor?.id);
      return Boolean(source && handoffProjectionIdentity(source)===predecessorIdentity &&
        !current.tabs.some(candidate=>candidate.id===childTabId || candidate.launchRequestId===request.requestId ||
          candidate.terminals.some(terminal=>terminal.id===childPaneId)) &&
        !current.canvasState.nodes.some(node=>node.id===`terminal-map-${childTabId}` || node.terminalTabId===childTabId));
    };
    if(!projectionMatches()){
      await complete(request.requestId,{ok:false,reason:"handoff-workspace-changed",childPaneId});return;
    }
    let lifecycleReceipt:unknown;
    try {
      const sourceSession='sourceSession' in beforeStartFence ? beforeStartFence.sourceSession:undefined;
      const receipt=await invoke<unknown>("handoff_lifecycle_quarantine",{requestId:request.requestId,
        descriptor:request.handoff,sourcePane:request.parentPaneId,targetPane:childPaneId,
        sourceSession,
        provider:request.provider,command,startupTask:request.task,cwd:cwd ?? null,cols,rows,earlierText,
        unsentDraft:{text:draft,submitted:false}});
      lifecycleReceipt=receipt;
      if(!await verifiedLifecycleReceipt(receipt,request.handoff,request.parentPaneId,sourceSession,childPaneId,draft,request.task)) {
        await complete(request.requestId,{ok:false,reason:"native-handoff-outcome-unverified",
          detail:"Retain the lifecycle operation for reconciliation; do not retry.",
          reconciliationRequired:true,childPaneId,lifecycleReceipt:receipt});
        return;
      }
      if(!projectionMatches()){
        await complete(request.requestId,{ok:false,reason:"native-handoff-projection-unverified",childPaneId,
          detail:"Native lifecycle may be committed; workspace identity changed. Reconcile without retry.",
          reconciliationRequired:true,lifecycleReceipt:receipt});return;
      }
      // Use the complete latest view, including notes/multi-selection and project
      // filters. addTab preserves it atomically if the operator moved away.
      const current=useWorkspaceStore.getState();
      const sourceNode=current.canvasState.nodes.find(node=>node.terminalTabId===predecessor?.id);
      const selectedIds=current.canvasState.selectedNodeIds ?? [];
      const watchingSource=current.activeTabId===predecessor?.id && Boolean(sourceNode) &&
        (!current.canvasState.selectedNodeId || current.canvasState.selectedNodeId===sourceNode!.id) &&
        selectedIds.every(id=>id===sourceNode!.id);
      current.addTab(tab,plan.placement,{preserveSelection:!watchingSource});
      const published=useWorkspaceStore.getState();
      const exact=published.tabs.filter(candidate=>candidate.id===childTabId);
      if(exact.length!==1 || exact[0].activePaneId!==tab.activePaneId || exact[0].splitLayout.id!==tab.splitLayout.id){
        throw Error("Published handoff card identity unverified; reconcile without retry.");
      }
      published.updateCanvasNode(`terminal-map-${tab.id}`,plan.placement,"workspace-update");
      if(predecessor && !useWorkspaceStore.getState().archivePredecessorPreservingSessions(predecessor.id,tab.id,earlierText)) {
        await complete(request.requestId,{ok:false,reason:"native-handoff-projection-unverified",
          detail:"Native lifecycle may be committed. Reconcile this operation; do not retry.",
          reconciliationRequired:true,childPaneId,lifecycleReceipt:receipt});
        return;
      }
      await complete(request.requestId,{ok:true,childPaneId,provider:request.provider,...(request.model ? {model:request.model}:{}),...(request.effort ? {effort:request.effort}:{}),lifecycleReceipt:receipt});
    } catch(error) {
      await complete(request.requestId,{ok:false,reason:lifecycleReceipt ? "native-handoff-projection-unverified":"native-handoff-boundary-denied",
        detail:String(error),childPaneId,reconciliationRequired:true,...(lifecycleReceipt ? {lifecycleReceipt}:{})});
    }
    return;
  }
  let startError: unknown = null;
  for (let attempt = 0; attempt < (managedAgent ? 1 : 4); attempt += 1) {
    try {
      await invoke("daemon_ensure_session", { id: childPaneId, cwd: cwd ?? null, command: managedAgent ? null : command, managedAgent, cols, rows });
      startError = null;
      break;
    } catch (error) {
      startError = error;
      await new Promise((wait) => window.setTimeout(wait, 500 * (attempt + 1)));
    }
  }
  if (startError) {
    await complete(request.requestId, { ok: false, reason: "start-failed", detail: String(startError), childPaneId });
    return;
  }
  const afterStartFence = await fence();
  if(!afterStartFence.ok){await complete(request.requestId,{ok:false,reason:afterStartFence.reason});return;}
  let runtimeRunId: string | undefined;
  const extractRuntimeRunId = (sessions: unknown): string | undefined => {
    if (!Array.isArray(sessions)) return undefined;
    const match = sessions.find(
      (entry): entry is { id?: unknown; runtimeRunId?: unknown } =>
        Boolean(entry && typeof entry === "object" && (entry as { id?: unknown }).id === childPaneId),
    );
    return typeof match?.runtimeRunId === "string" && match.runtimeRunId.length > 0
      ? match.runtimeRunId
      : undefined;
  };
  if(managedAgent) {
    try {
      const sessions=await invoke<unknown>("daemon_list_sessions",{existingOnly:true});
      if(!verifyManagedChildSession(sessions,childPaneId,managedAgent.provider)) throw Error("Managed runtime read-back unverified; no fallback launch or retry.");
      runtimeRunId = extractRuntimeRunId(sessions);
    } catch(error) {
      await complete(request.requestId,{ok:false,reason:"managed-runtime-unverified",detail:String(error),childPaneId,reconciliationRequired:true});
      return;
    }
    try {
      const current=useWorkspaceStore.getState();
      if(request.version===2) {
        const freshPlan=planChildLaunch({request,tabs:current.tabs,groups:current.groups,nodes:current.canvasState.nodes,size:DEFAULT_CHILD_SIZE});
        if(!freshPlan.ok || freshPlan.projectId!==plan.projectId) throw Error("Project changed after managed launch; reconcile existing runtime without retry.");
      }
      current.addTab(tab,plan.placement,{preserveSelection:true,...(request.version===2 ? {preserveProjectOwnership:true}: {})});
      after=useWorkspaceStore.getState();
      after.updateCanvasNode(`terminal-map-${tab.id}`,plan.placement,"workspace-update");
    } catch(error) {
      await complete(request.requestId,{ok:false,reason:"managed-projection-unverified",detail:String(error),childPaneId,reconciliationRequired:true});
      return;
    }
  } else {
    try {
      const sessions = await invoke<unknown>("daemon_list_sessions", { existingOnly: true });
      runtimeRunId = extractRuntimeRunId(sessions);
    } catch {
      // Best-effort runtimeRunId readback for shell children.
    }
  }
  if(predecessor) after.archivePredecessor(predecessor.id,tab.id,earlierText);
  if (draft) void carryDraft(childPaneId, draft);
  await complete(request.requestId, {
    ok: true,
    parentPaneId: request.parentPaneId ?? null,
    childTabId: tab.id,
    childPaneId,
    ...(runtimeRunId ? { runtimeRunId } : {}),
    ...(request.model ? { model: request.model } : {}),
    ...(request.effort ? { effort: request.effort } : {}),
    replacedTabId: predecessor?.id ?? null,
    provider: request.provider,
  });
}

/**
 * S2.41: the app process already started the session (see child_intake.rs). Put its card on
 * the map under the ids the backend minted, then tell the backend it is attached. A running
 * session is never hidden: if the parent or the cap refuses a link, it is shown unlinked.
 */
async function attachIntake(text: string) {
  const { invoke } = await import("@tauri-apps/api/core");
  const mark = (state: "attached" | "refused", reason?: string) =>
    invoke("child_intake_mark", { requestId, state, reason: reason ?? null }).catch((error) =>
      console.warn("[child-terminals] could not mark intake record:", error),
    );
  let record: { requestId: string; childTabId: string; activePaneId: string; request: unknown };
  try {
    record = JSON.parse(text);
  } catch {
    return;
  }
  const requestId = record.requestId;
  // The request is long since taken: judge its shape, not its age.
  const createdAt = Number((record.request as { createdAt?: unknown })?.createdAt);
  const parsed = parseChildRequest(JSON.stringify(record.request), createdAt);
  if (!parsed.ok) {
    await mark("refused", parsed.reason);
    return;
  }
  let request = parsed.request;
  const store = useWorkspaceStore.getState();
  if (store.tabs.some((tab) => tab.id === record.childTabId)) {
    await mark("attached");
    return;
  }
  const parentNode = request.parentPaneId
    ? store.canvasState.nodes.find(
        (node) => node.terminalTabId && request.parentPaneId!.startsWith(`terminal-${node.terminalTabId}-`),
      )
    : undefined;
  const size = parentNode ? { width: parentNode.width, height: parentNode.height } : DEFAULT_CHILD_SIZE;
  const planFor = (r: typeof request) =>
    planChildLaunch({ request: r, tabs: store.tabs, groups: store.groups, nodes: store.canvasState.nodes, size });
  let plan = planFor(request);
  if (!plan.ok && plan.reason !== "duplicate-request") {
    request = { ...request, parentPaneId: undefined };
    plan = planFor(request);
  }
  if (!plan.ok) {
    await mark(plan.reason === "duplicate-request" ? "attached" : "refused", plan.reason);
    return;
  }
  const previousTabId = store.activeTabId;
  const previousTerminalId = store.activeTerminalId;
  try {
    store.addTab(
      {
        id: record.childTabId,
        activePaneId: record.activePaneId,
        splitLayout: { id: record.activePaneId, type: "terminal" },
        title: `${plan.link ? "Helper" : "Agent"}: ${request.title ?? request.task}`,
        emoji: "↳",
        color: HELPER_TERMINAL_COLOR,
        initialCwd: request.cwd,
        groupId: plan.parentTab?.groupId,
        childOf: plan.link,
      },
      plan.placement,
      { preserveSelection: true },
    );
  } catch (error) {
    await mark("refused", String(error));
    return;
  }
  const after = useWorkspaceStore.getState();
  if (!after.tabs.some((tab) => tab.id === record.childTabId)) {
    await mark("refused", "card-not-added");
    return;
  }
  after.updateCanvasNode(`terminal-map-${record.childTabId}`, plan.placement, "workspace-update");
  if (previousTabId && after.tabs.some((tab) => tab.id === previousTabId)) {
    after.setActiveTab(previousTabId);
    after.setActiveTerminal(previousTerminalId);
  }
  await mark("attached");
}

async function handleExclusiveOwner(request:ExclusiveOwnerChildRequest) {
  const workspace=()=>{const s=useWorkspaceStore.getState();return{tabs:s.tabs,groups:s.groups,nodes:s.canvasState.nodes};};
  const plan=planExclusiveOwnerProjection(request,workspace());
  if(!plan.ok){await complete(request.requestId,{ok:false,reason:plan.reason,reconciliationRequired:true});return;}
  const now=Date.now();recentLaunches=recentLaunches.filter(at=>now-at<SPAWN_WINDOW_MS);
  if(recentLaunches.length>=MAX_SPAWNS_PER_WINDOW){await complete(request.requestId,{ok:false,reason:'rate-limited'});return;}
  recentLaunches.push(now);
  const {invoke}=await import('@tauri-apps/api/core');
  const result=await createExclusiveOwnerChild(request,{workspace,invoke,checkpoint:checkpointWorkspaceForOwnerLaunch,
    publishPending:async r=>{
      const fresh=planExclusiveOwnerProjection(r,workspace()),pane=parseRuntimePaneId(r.paneId);
      if(!fresh.ok||!pane)throw Error('owner project or target changed');
      useWorkspaceStore.getState().addTab({id:r.tabId,activePaneId:pane.paneId,splitLayout:{id:pane.paneId,type:'terminal'},
        title:'Starting work on your request',emoji:'↳',color:HELPER_TERMINAL_COLOR,initialCwd:r.cwd,projectCwd:r.cwd,
        groupId:r.projectId,launchRequestId:r.requestId,unstarted:true,scopedRuntime:pendingOwnerBinding(r)},fresh.placement,
        {preserveProjectOwnership:true,preserveSelection:true});
      // Give the existing visible-card projection a paint before native work.
      await new Promise<void>(resolve=>window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>resolve())));
    },
    publishReady:async(r,binding)=>{
      if(!pendingOwnerProjectionMatches(r,workspace()))throw Error('pending owner card changed');
      useWorkspaceStore.getState().updateTab(r.tabId,{scopedRuntime:binding,unstarted:false,title:'Agent for your request'});
    },
  });
  await complete(request.requestId,result);
}

// This lane never creates a command or calls ordinary ensure-session. The
// native receipt precedes the card, whose persisted binding is attach-only.
async function handleScoped(request: ScopedChildRequest) {
  const projection = () => {
    const state = useWorkspaceStore.getState();
    return planScopedChildProjection(request, { tabs: state.tabs, groups: state.groups, nodes: state.canvasState.nodes });
  };
  const plan = projection();
  if (!plan.ok) { await complete(request.requestId, { ok: false, reason: plan.reason }); return; }
  const now = Date.now();
  recentLaunches = recentLaunches.filter(at => now - at < SPAWN_WINDOW_MS);
  if (recentLaunches.length >= MAX_SPAWNS_PER_WINDOW) {
    await complete(request.requestId, { ok: false, reason: 'rate-limited' }); return;
  }
  recentLaunches.push(now);
  const { invoke } = await import('@tauri-apps/api/core');
  const result = await createScopedChild(request, { invoke,
    publish: async (created, receipt) => {
      const fresh = projection();
      const target = parseRuntimePaneId(created.scopeCreation.targetPaneId);
      if (!fresh.ok || !target) throw Error('Scoped project or target changed before projection.');
      useWorkspaceStore.getState().addTab({
        id: target.tabId, activePaneId: target.paneId,
        splitLayout: { id: target.paneId, type: 'terminal' },
        title: created.title || 'Working on your request', emoji: '↳', color: HELPER_TERMINAL_COLOR,
        initialCwd: created.cwd, projectCwd: created.cwd, groupId: created.projectId,
        launchRequestId: created.requestId,
        scopedRuntime: { targetPaneId: created.scopeCreation.targetPaneId,
          runtimeRunId: receipt.runtimeRunId as string, authorityId: created.scopeCreation.authorityId,
          creationRequestId: created.requestId, policySha256: created.scopeCreation.policySha256 },
      }, fresh.placement, { preserveProjectOwnership: true, preserveSelection: true });
    },
  });
  await complete(request.requestId, result);
}

/** UI projection identity only; the private host verifies native authority/scope. */
function handoffProjectionIdentity(tab:Tab):string {
  return JSON.stringify({id:tab.id,activePaneId:tab.activePaneId,groupId:tab.groupId ?? null,
    initialCwd:tab.initialCwd ?? null,projectCwd:tab.projectCwd ?? null,childOf:tab.childOf ?? null,splitLayout:tab.splitLayout,
    terminals:tab.terminals.map(terminal=>({id:terminal.id,paneId:terminal.paneId}))});
}

/** Check the durable host receipt; never infer success from a resolved invoke. */
async function verifiedLifecycleReceipt(value:unknown,descriptor:{path:string;sha256:string;generation:string},
  sourcePane:string|undefined,sourceSession:string|undefined,targetPane:string,draft:string,startupTask:string):Promise<boolean> {
  if(!value || typeof value!=="object")return false;
  const r=value as Record<string,any>,native=r.receipt;
  const hash=(x:unknown)=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
  const identity=(x:unknown)=>typeof x==="string"&&x.length>0;
  if(!identity(r.operationId)||!hash(r.actionHash)||!hash(r.head)||!hash(r.checkpointHash)||!hash(r.decisionHash)||
    !identity(r.generation)||!Number.isSafeInteger(r.through)||r.through<1||!native||
    native.operationId!==r.operationId||native.actionHash!==r.actionHash||native.head!==r.head||
    native.through!==r.through||native.generation!==r.generation||native.checkpointHash!==r.checkpointHash||
    native.decisionHash!==r.decisionHash||!Number.isSafeInteger(native.epoch)||native.epoch<0||
    !Number.isSafeInteger(native.decisionRevision)||native.decisionRevision<1||
    native.sourcePane!==sourcePane||native.targetPane!==targetPane||
    !identity(native.sourceSession)||!identity(native.targetSession)||native.sourceSession===native.targetSession||
    (sourceSession && native.sourceSession!==sourceSession)||native.startOwnership!=="committed"||
    native.archiveOwnership!=="committed"||native.descriptor?.path!==descriptor.path||
    native.descriptor?.sha256!==descriptor.sha256||native.descriptor?.generation!==descriptor.generation)return false;
  const bytes=new TextEncoder().encode(draft);
  const draftHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))).map(n=>n.toString(16).padStart(2,"0")).join("");
  const taskBytes=new TextEncoder().encode(startupTask);
  const taskHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",taskBytes))).map(n=>n.toString(16).padStart(2,"0")).join("");
  const task=native.startupTask;
  if(task?.bytes!==taskBytes.byteLength || task.sha256!==taskHash || task.status!=="withheld" || task.submitted!==false)return false;
  const kept=native.unsentDraft;
  return kept?.sha256===draftHash&&kept.bytes===bytes.byteLength&&kept.targetPane===targetPane&&
    kept.targetSession===native.targetSession&&kept.status==="retained-unsent"&&kept.submitted===false;
}

/** Type the operator's unsent text, without sending it, into the new agent's box once it is up. */
async function carryDraft(sessionId: string, draft: string) {
  const { invoke } = await import("@tauri-apps/api/core");
  const { inputBoxIsUp, pasteWithoutSubmitting } = await import("./handoverDraft");
  const { plainTerminalText } = await import("./plainTerminalText");
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await new Promise((wait) => window.setTimeout(wait, 1500));
    let screen = "";
    try {
      screen = await invoke<string>("grid_screen_text", { id: sessionId });
    } catch {
      try {
        screen = plainTerminalText(await invoke<string>("daemon_snapshot_session", { id: sessionId }));
      } catch {
        continue;
      }
    }
    if (!inputBoxIsUp(screen)) continue;
    await new Promise((wait) => window.setTimeout(wait, 1500));
    try {
      await invoke("daemon_write_session", { id: sessionId, data: pasteWithoutSubmitting(draft) });
    } catch {
      /* the session ended before the box was ready; the text stays in the earlier-session copy */
    }
    return;
  }
}

let migrated = false;

/**
 * The first helpers were saved as agent-run workstreams, which brought up the
 * "Agent runs" panel. Turn any such saved helper into a plain helper terminal.
 */
function migrateEarlyHelpers() {
  const store = useWorkspaceStore.getState();
  for (const tab of store.tabs) {
    const legacy = (tab.workstream as { childOf?: Tab["childOf"] } | undefined)?.childOf;
    if (!legacy) continue;
    store.updateTab(tab.id, {
      workstream: undefined,
      childOf: tab.childOf ?? legacy,
      color: HELPER_TERMINAL_COLOR,
      emoji: "\u21B3",
      title: tab.title.startsWith("Helper: ") ? tab.title : `Helper: ${tab.title}`,
    });
  }
}

/** Tell the backend what this window is doing, from the moment it runs, so a missing listener signal can be told apart from a window that is still loading. */
async function reportWindowState(state: "loading" | "polling" | "failed", reason?: string) {
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("child_requests_window_state", { state, reason: reason ?? null });
  } catch {
    /* the signal is advisory; never break the poll for it */
  }
}

async function tick() {
  if (ticking) return;
  if (useWorkspaceStore.getState().hydrating) {
    void reportWindowState("loading");
    return;
  }
  ticking = true;
  try {
    if (!migrated) {
      migrated = true;
      migrateEarlyHelpers();
    }
    const { invoke } = await import("@tauri-apps/api/core");
    // Sessions the app process already started: show their cards (one at a time, like requests).
    // Never let this step break the request poll below.
    try {
      const pending = await invoke<string[] | undefined>("child_intake_list");
      for (const text of Array.isArray(pending) ? pending : []) await attachIntake(text);
    } catch (error) {
      console.warn("[child-terminals] could not attach started helpers:", error);
    }
    const requests = await invoke<string[]>("child_requests_take",{projectLaunchVersion:2,ownerExclusiveLaunchVersion:1});
    // One at a time: each placement must see the card the previous one added.
    for (const raw of requests) await handle(raw);
    void reportWindowState("polling");
  } catch (error) {
    console.warn("[child-terminals] poll failed:", error);
    void reportWindowState("failed", String((error as { message?: unknown })?.message ?? error));
  } finally {
    ticking = false;
  }
}

// Agent-requested terminals are ON by default: an agent asked to start another
// instance must reach the map without anyone flipping a hidden flag (that flag
// being off is why spawn requests used to time out). Requests only come from this
// user's own processes (the request folder is mode 0700) and are rate limited.
// Turn off with localStorage `termfleet.experimental.helperTerminals` = "0".
const HELPER_TERMINALS_OPT_IN_KEY = "termfleet.experimental.helperTerminals";

function helperTerminalsEnabled() {
  try {
    return window.localStorage.getItem(HELPER_TERMINALS_OPT_IN_KEY) !== "0";
  } catch {
    return true;
  }
}

export function startChildRequestLoop() {
  if (started || !hasTauri() || !helperTerminalsEnabled()) return;
  started = true;
  window.setInterval(() => void tick(), POLL_INTERVAL_MS);
}
