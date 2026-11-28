export function normalizeCommand(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export type CommandAction = {
  id: string;
  label: string;
  detail: string;
  keywords: string[];
  scope: "actions" | "sessions" | "files" | "panes" | "launch_configs";
  shortcut?: string;
  Icon?: unknown;
  run: () => void;
};

export const COMMAND_SCOPES = [
  { id: "actions", label: "actions", prefix: "actions:" },
  { id: "sessions", label: "sessions", prefix: "sessions:" },
  { id: "files", label: "files", prefix: "files:" },
  { id: "panes", label: "panes", prefix: "panes:" },
  { id: "launch_configs", label: "launch", prefix: "launch_configs:" },
] as const;

export function actionMatches(action: CommandAction, query: string) {
  if (!query) return true;
  const scope = COMMAND_SCOPES.find((candidate) => query.startsWith(candidate.prefix));
  if (scope && action.scope !== scope.id) return false;
  const scopedQuery = scope ? normalizeCommand(query.slice(scope.prefix.length)) : query;
  if (!scopedQuery) return true;
  const haystack = normalizeCommand(
    [action.label, action.detail, ...action.keywords].join(" ")
  );
  return haystack.includes(scopedQuery);
}

