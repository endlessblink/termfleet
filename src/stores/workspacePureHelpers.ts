import type { CanvasNode, Group, Tab } from "../lib/types";

export function snapCanvasCoordinate(value: number) {
  return Math.round(value);
}

export function cloneCanvasNode(node: CanvasNode): CanvasNode {
  return {
    ...node,
    taskBinding: node.taskBinding ? { ...node.taskBinding } : undefined,
  };
}

export function tabForFreshRestore(tab: Tab): Tab {
  return {
    ...tab,
    terminals: [],
    splitLayout: structuredClone(tab.splitLayout),
    workstream: tab.workstream ? structuredClone(tab.workstream) : undefined,
  };
}

export function terminalNodePosition(index: number) {
  return {
    x: 120 + (index % 3) * 1260,
    y: 100 + Math.floor(index / 3) * 800,
  };
}

export function normalizeProjectPath(path?: string | null) {
  const trimmed = path?.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, "") || trimmed;
}

export function projectNameFromPath(path: string) {
  return path.split("/").filter(Boolean).pop() || path || "Project";
}

export function generatedProjectNameForRoot(projectRoot?: string | null) {
  const normalizedRoot = normalizeProjectPath(projectRoot);
  return normalizedRoot ? projectNameFromPath(normalizedRoot) : null;
}

export function isCategoryProjectName(name?: string | null) {
  return /^(?:data|ai-development|content-creation|web-dev|devops|productivity|freelance|misc|bots\+automation|bots-automation)$/i.test(
    name?.trim() ?? "",
  );
}


export function isLegacyAnonymousRecoveredTab(tab: Tab) {
  return (
    tab.id.startsWith("recovered-tab-") ||
    (tab.title === "Recovered" && !tab.initialCwd && !tab.workstream)
  );
}

export function withoutLegacyRecoveredTabs(tabs: Tab[]) {
  return tabs.filter((tab) => !isLegacyAnonymousRecoveredTab(tab));
}

export function groupLooksAutoNamed(group: Group, projectRoot?: string | null) {
  const root = normalizeProjectPath(projectRoot ?? group.projectRoot);
  const rootTail = root ? projectNameFromPath(root) : undefined;
  return Boolean(
    group.name?.toLocaleLowerCase() === rootTail?.toLocaleLowerCase() ||
      projectNameIsRootAncestor(group.name, root) ||
      isCategoryProjectName(group.name),
  );
}

export function projectNameAfterRootChange(group: Group, nextRoot?: string | null) {
  const previousGeneratedName = generatedProjectNameForRoot(group.projectRoot);
  const nextGeneratedName = generatedProjectNameForRoot(nextRoot);
  if (!nextGeneratedName) return group.name;
  return !previousGeneratedName ||
    group.name === previousGeneratedName ||
    groupLooksAutoNamed(group, nextRoot)
    ? nextGeneratedName
    : group.name;
}

export function projectIdFromPath(path: string, groups: Group[]) {
  let hash = 0;
  for (let index = 0; index < path.length; index += 1) {
    hash = ((hash << 5) - hash + path.charCodeAt(index)) | 0;
  }
  const base = `project-${Math.abs(hash).toString(36)}`;
  let candidate = base;
  let suffix = 2;
  const groupIds = new Set(groups.map((group) => group.id));
  while (groupIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

export function pathBelongsToProject(path: string, projectRoot?: string | null) {
  const normalizedPath = normalizeProjectPath(path);
  const normalizedRoot = normalizeProjectPath(projectRoot);
  if (!normalizedPath || !normalizedRoot) return false;
  return (
    normalizedPath === normalizedRoot ||
    normalizedPath.startsWith(`${normalizedRoot}/`)
  );
}

export function projectNameIsRootAncestor(
  projectName: string,
  projectRoot?: string | null,
) {
  const root = normalizeProjectPath(projectRoot);
  if (!root) return false;
  return root.split("/").filter(Boolean).slice(0, -1).includes(projectName);
}

export function projectGroupIsShallowCategory(group: Group, path: string) {
  const root = normalizeProjectPath(group.projectRoot);
  if (!root || root === path || !pathBelongsToProject(path, root)) return false;
  return (
    groupLooksAutoNamed(group, root) &&
    isCategoryProjectName(projectNameFromPath(root))
  );
}

export function isCommonNonProjectChild(name?: string) {
  return /^(?:src|source|lib|components|pages|app|tests?|spec|docs?|scripts?|bin|dist|build|target|node_modules|src-tauri|public|assets|static|config|configs?)$/i.test(
    name ?? "",
  );
}

export function projectGroupIsShallowAncestor(group: Group, path: string) {
  const root = normalizeProjectPath(group.projectRoot);
  if (!root || root === path || !pathBelongsToProject(path, root)) return false;
  if (!groupLooksAutoNamed(group, root)) return false;
  const relativeParts = path.slice(root.length + 1).split("/").filter(Boolean);
  if (relativeParts.length !== 1) return false;
  return !isCommonNonProjectChild(relativeParts[0]);
}

export function bestProjectGroupForPath(path: string, groups: Group[]) {
  const candidates = groups
    .filter((group) => pathBelongsToProject(path, group.projectRoot))
    .sort((left, right) => {
      const leftRoot = normalizeProjectPath(left.projectRoot) ?? "";
      const rightRoot = normalizeProjectPath(right.projectRoot) ?? "";
      return rightRoot.length - leftRoot.length;
    });
  const best = candidates[0];
  return best &&
    !projectGroupIsShallowCategory(best, path) &&
    !projectGroupIsShallowAncestor(best, path)
    ? best
    : undefined;
}

export function shouldDropEmptyGeneratedProjectGroup(
  group: Group,
  usedGroupIds: Set<string>,
) {
  return (
    !usedGroupIds.has(group.id) &&
    group.emojiSource !== "user" &&
    (isCategoryProjectName(group.name) ||
      isCategoryProjectName(projectNameFromPath(group.projectRoot ?? "")) ||
      projectNameIsRootAncestor(group.name, group.projectRoot))
  );
}

export function shouldDropEmptyGeneratedAncestorGroup(
  group: Group,
  groups: Group[],
  usedGroupIds: Set<string>,
) {
  const root = normalizeProjectPath(group.projectRoot);
  if (
    !root ||
    usedGroupIds.has(group.id) ||
    group.emojiSource === "user" ||
    !groupLooksAutoNamed(group, root)
  ) {
    return false;
  }
  return groups.some(
    (candidate) =>
      candidate.id !== group.id &&
      usedGroupIds.has(candidate.id) &&
      pathBelongsToProject(candidate.projectRoot ?? "", root),
  );
}

export function disambiguateGeneratedProjectNames(groups: Group[]) {
  const byName = new Map<string, Group[]>();
  for (const group of groups) {
    const root = normalizeProjectPath(group.projectRoot);
    if (!root || group.emojiSource === "user") continue;
    const generatedName = projectNameFromPath(root);
    if (
      group.name !== generatedName &&
      !group.name.startsWith(`${generatedName} · `)
    )
      continue;
    const key = generatedName.toLocaleLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), group]);
  }

  const duplicateNames = new Set(
    [...byName.values()]
      .filter((candidates) => candidates.length > 1)
      .flat()
      .map((group) => group.id),
  );
  if (duplicateNames.size === 0) return groups;

  return groups.map((group) => {
    if (!duplicateNames.has(group.id)) return group;
    const root = normalizeProjectPath(group.projectRoot) ?? "";
    const parts = root.split("/").filter(Boolean);
    const generatedName = projectNameFromPath(root);
    const parent = parts[parts.length - 2];
    return parent && parent !== generatedName
      ? { ...group, name: `${generatedName} · ${parent}` }
      : group;
  });
}

export function terminalLiveCwd(tab: Tab, liveCwds?: Record<string, string>) {
  if (!liveCwds) return undefined;
  const activeTerminal = tab.terminals.find(
    (terminal) => terminal.paneId === tab.activePaneId,
  );
  if (activeTerminal && liveCwds[activeTerminal.id])
    return liveCwds[activeTerminal.id];
  return tab.terminals.map((terminal) => liveCwds[terminal.id]).find(Boolean);
}

export function terminalProjectPath(
  tab: Tab,
  nodesByTabId: Map<string, CanvasNode>,
  liveCwds?: Record<string, string>,
  liveGitRoots?: Record<string, string>,
) {
  const activeTerminal = tab.terminals.find(
    (terminal) => terminal.paneId === tab.activePaneId,
  );
  const terminalIds = [
    ...(activeTerminal ? [activeTerminal.id] : []),
    ...tab.terminals
      .filter((terminal) => terminal.id !== activeTerminal?.id)
      .map((terminal) => terminal.id),
  ];
  const startCwd =
    tab.projectCwd ?? tab.initialCwd ?? nodesByTabId.get(tab.id)?.terminalCwd;
  const currentPath = normalizeProjectPath(
    startCwd || terminalLiveCwd(tab, liveCwds),
  );
  for (const terminalId of terminalIds) {
    const gitRoot = normalizeProjectPath(liveGitRoots?.[terminalId]);
    if (gitRoot && currentPath && pathBelongsToProject(currentPath, gitRoot))
      return gitRoot;
  }
  return currentPath;
}

export function isScratchPath(path: string) {
  return (
    /^\/(tmp|var\/tmp)(\/|$)/.test(path) ||
    path.includes("/.dev-tmp/") ||
    path.includes("/scratchpad")
  );
}
