export interface GridFeedStatus {
  version: 1;
  id: string;
  feedId: string;
  sequence: number;
  state: "awaiting-snapshot" | "connected" | "disconnected";
}

// This is output connectivity only; it says nothing about provider activity.
export function acceptGridFeedStatus(value: unknown, id: string, previous: GridFeedStatus | null): GridFeedStatus | null {
  if (!value || typeof value !== "object") return null;
  const status = value as GridFeedStatus;
  if (status.version !== 1 || status.id !== id ||
      typeof status.feedId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(status.feedId) ||
      !Number.isSafeInteger(status.sequence) || status.sequence < 0 ||
      !["awaiting-snapshot", "connected", "disconnected"].includes(status.state)) return null;
  if (previous && (status.feedId !== previous.feedId || status.sequence < previous.sequence ||
      (status.sequence === previous.sequence && status.state !== previous.state))) return null;
  return status;
}

export function gridFeedNotice(status: GridFeedStatus | null): string | null {
  if (!status) return "Terminal output connection is unverified.";
  if (status.state === "connected") return null;
  return status.state === "disconnected"
    ? "Terminal output disconnected. Reconnecting…"
    : "Connecting to terminal output…";
}
