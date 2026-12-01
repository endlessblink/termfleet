import { projectEmojiFor } from "../lib/projectEmoji";
import { IDENTITY_COLORS } from "../lib/tokens";
import type {
CanvasState,
Group,
Tab
} from "../lib/types";
import {
bestProjectGroupForPath,
disambiguateGeneratedProjectNames,
groupLooksAutoNamed,
isScratchPath,
normalizeProjectPath,
pathBelongsToProject,
projectIdFromPath,
projectNameFromPath,
shouldDropEmptyGeneratedAncestorGroup,
shouldDropEmptyGeneratedProjectGroup,
terminalLiveCwd,
terminalProjectPath
} from "./workspacePureHelpers";
import {
createAgentWorkstreamRunId
} from "./workspaceWorkstreamHelpers";
export { createAgentWorkstreamRunId };

const GROUP_COLORS = IDENTITY_COLORS;

export function reconcileProjectGroups(
  tabs: Tab[],
  groups: Group[],
  canvasState: CanvasState,
  liveCwds?: Record<string, string>,
  liveGitRoots?: Record<string, string>
) {
  const nodesByTabId = new Map(
    canvasState.nodes
      .filter((node) => node.type === "terminal" && node.terminalTabId)
      .map((node) => [node.terminalTabId as string, node])
  );
  // One canonical group per normalized project path. The first group seen for a
  // root wins; later groups with the SAME root are duplicates (e.g. a folder
  // re-opened, which used to mint a fresh random group id each time) — they are
  // dropped and their tabs remapped onto the canonical group. (TC-034)
  const groupsByRoot = new Map<string, Group>();
  // A group keeps the icon it has: auto-picks happen once, for groups with none,
  // and avoid every icon already in use. Only the user changes it afterwards.
  const generatedEmojis = new Set<string>(
    groups.map((group) => group.emoji).filter((value): value is string => Boolean(value)),
  );
  const remap = new Map<string, string>(); // duplicate group id -> canonical id
  const nextGroups: Group[] = [];
  for (const group of groups) {
    const projectRoot = normalizeProjectPath(group.projectRoot);
    const generatedName = projectRoot ? projectNameFromPath(projectRoot) : group.name;
    const name = projectRoot && groupLooksAutoNamed(group, projectRoot) ? generatedName : group.name;
    const emoji = group.emoji ?? projectEmojiFor(projectRoot ?? group.name, generatedEmojis);
    generatedEmojis.add(emoji);
    const emojiSource: Group["emojiSource"] = group.emojiSource === "user" ? "user" : "generated";
    const normalizedGroup =
      (projectRoot && projectRoot !== group.projectRoot) ||
      group.name !== name ||
      group.emoji !== emoji ||
      group.emojiSource !== emojiSource
      ? { ...group, name, projectRoot: projectRoot ?? group.projectRoot, emoji, emojiSource }
      : group;
    if (projectRoot) {
      const canonical = groupsByRoot.get(projectRoot);
      if (canonical) {
        remap.set(group.id, canonical.id);
        continue; // collapse duplicate project group
      }
      groupsByRoot.set(projectRoot, normalizedGroup);
    }
    nextGroups.push(normalizedGroup);
  }
  const groupIds = new Set(nextGroups.map((group) => group.id));

  const ensureGroupForPath = (path: string) => {
    const existing = groupsByRoot.get(path);
    if (existing) return existing;

    const group: Group = {
      id: projectIdFromPath(path, nextGroups),
      name: projectNameFromPath(path),
      color: GROUP_COLORS[nextGroups.length % GROUP_COLORS.length],
      emoji: projectEmojiFor(path, generatedEmojis),
      emojiSource: "generated",
      projectRoot: path,
    };
    if (group.emoji) generatedEmojis.add(group.emoji);
    nextGroups.push(group);
    groupsByRoot.set(path, group);
    groupIds.add(group.id);
    return group;
  };

  const adoptParentGroupIds = new Set<string>();
  const nextTabsByPath = tabs.map((rawTab) => {
    // A card sits in the project its terminal is working in. The folder it works in
    // is remembered on the card (projectCwd), so a restart or a click that refreshes
    // the live folder never flips it back to where it began; it only moves when the
    // terminal really enters another project folder.
    let tab = rawTab;
    const liveFolder = normalizeProjectPath(terminalLiveCwd(tab, liveCwds));
    const liveGitRoot = normalizeProjectPath(
      tab.terminals.map((terminal) => liveGitRoots?.[terminal.id]).find(Boolean),
    );
    const liveGroup = liveFolder ? bestProjectGroupForPath(liveFolder, nextGroups) : undefined;
    const currentGroupId = tab.groupId ? remap.get(tab.groupId) ?? tab.groupId : null;
    const ownedFolder = normalizeProjectPath(tab.projectCwd ?? tab.initialCwd ?? nodesByTabId.get(tab.id)?.terminalCwd);
    // A live terminal entering a separate folder (or a nested git repository under a
    // parent workspace folder like ai-development/master-plan) needs its own project
    // even before a group exists. Browsing subfolders of the same git repo keeps it.
    const enteredNestedRepo =
      Boolean(liveGitRoot) &&
      Boolean(ownedFolder) &&
      liveGitRoot !== ownedFolder &&
      (!liveFolder || pathBelongsToProject(liveFolder, liveGitRoot!));
    const separateUnknownFolder = liveFolder && !liveGroup && ownedFolder &&
      !isScratchPath(liveFolder) &&
      ((!pathBelongsToProject(liveFolder, ownedFolder) &&
        !pathBelongsToProject(ownedFolder, liveFolder)) ||
        enteredNestedRepo);
    if (liveFolder && ((liveGroup && liveGroup.id !== currentGroupId) || separateUnknownFolder) && liveFolder !== tab.projectCwd) {
      tab = { ...tab, projectCwd: enteredNestedRepo && liveGitRoot ? liveGitRoot : liveFolder };
    }
    // Path-based project membership: when nested project roots match the same cwd,
    // the deepest root wins (e.g. parent checkout vs nested app). Otherwise
    // same-path terminals collapse into one canonical project. (TC-034)
    const path = terminalProjectPath(tab, nodesByTabId, liveCwds, liveGitRoots);
    if (!path && tab.groupId && remap.has(tab.groupId)) {
      return { ...tab, groupId: remap.get(tab.groupId) ?? null };
    }
    if (!path) return tab.groupId ? { ...tab, groupId: null } : tab;

    const known = bestProjectGroupForPath(path, nextGroups);
    if (!known && tab.childOf && isScratchPath(path)) {
      // A helper started in a throwaway scratch folder must not mint a project of its
      // own: it follows its parent (below). A helper in any real project folder (even
      // one with no group yet, like botson started from a termfleet card) gets that
      // project's own group.
      adoptParentGroupIds.add(tab.id);
      return tab;
    }
    const group = known ?? ensureGroupForPath(path);
    if (tab.groupId === group.id) return tab;
    return { ...tab, groupId: group.id };
  });

  // A helper terminal an agent started lives in the project of the folder it works
  // in (its link line still shows who started it). Only a helper with no folder of
  // its own falls back to its parent's project.
  const nextTabs = nextTabsByPath.map((tab) => {
    const parentTabId = tab.childOf?.parentTabId;
    if (!parentTabId || terminalProjectPath(tab, nodesByTabId, liveCwds, liveGitRoots)) return tab;
    const parent = nextTabsByPath.find((candidate) => candidate.id === parentTabId);
    return adoptParentGroupIds.has(tab.id) && parent?.groupId && tab.groupId !== parent.groupId
      ? { ...tab, groupId: parent.groupId }
      : tab;
  });

  const usedGroupIds = new Set(nextTabs.map((tab) => tab.groupId).filter((id): id is string => Boolean(id)));
  const finalGroups = disambiguateGeneratedProjectNames(nextGroups.filter((group) =>
    !shouldDropEmptyGeneratedProjectGroup(group, usedGroupIds) &&
    !shouldDropEmptyGeneratedAncestorGroup(group, nextGroups, usedGroupIds)
  ));

  const changed =
    finalGroups.length !== groups.length ||
    finalGroups.some((group, index) => group !== groups[index]) ||
    nextTabs.some((tab, index) => tab !== tabs[index]);

  return changed ? { tabs: nextTabs, groups: finalGroups } : { tabs, groups };
}

export function activeProjectContextAfterReconcile(
  state: {
    tabs: Tab[];
    activeTabId: string | null;
    activeGroupFilter: string | null;
    activeGroupId: string | null;
    projectRoot: string | null;
  },
  tabs: Tab[],
  groups: Group[]
) {
  const previousActiveTab = state.tabs.find((tab) => tab.id === state.activeTabId);
  const nextActiveTab = tabs.find((tab) => tab.id === state.activeTabId);
  if (!previousActiveTab || !nextActiveTab || previousActiveTab.groupId === nextActiveTab.groupId) {
    return {};
  }
  if (previousActiveTab.groupId === null) return {};
  const wasFollowingPreviousProject =
    state.activeGroupFilter === previousActiveTab.groupId ||
    state.activeGroupId === previousActiveTab.groupId;
  if (!wasFollowingPreviousProject) return {};
  const nextProject = nextActiveTab.groupId
    ? groups.find((group) => group.id === nextActiveTab.groupId)
    : null;
  return {
    activeGroupFilter: nextActiveTab.groupId,
    activeGroupId: nextActiveTab.groupId,
    projectRoot: nextProject?.projectRoot ?? nextActiveTab.initialCwd ?? state.projectRoot,
  };
}

