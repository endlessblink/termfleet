import type { CanvasNode, Tab } from "../lib/types";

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
