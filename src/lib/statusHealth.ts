// The bottom bar in plain words (approved chat design, 17 Nov 2026): one quiet line that says everything is running,
// and speaks up only when there is something the person can do. Pure: counts in, sentences out.
// The technical words (PTY, recovery states, pressure numbers) stay available, folded, for a developer.

export type HealthInput = {
  /** Terminals a live process backs right now. */
  running: number;
  /** Terminals that came back by themselves after a restart. */
  reconnected: number;
  /** Terminals whose process is gone or could not be reached (failed or stale). */
  stopped: number;
  /** Terminals whose program ended on its own. */
  ended: number;
  /** True only when the computer is under high pressure. */
  busy: boolean;
};

export type HealthAction = "show-stopped";

export type HealthItem = {
  key: "stopped" | "busy" | "running" | "reconnected" | "ended";
  text: string;
  /** True when this is something the person can act on, or should know now. */
  attention: boolean;
  action?: { kind: HealthAction; label: string };
};

export type HealthLine = {
  text: string;
  attention: boolean;
  action?: { kind: HealthAction; label: string };
};

const terminals = (count: number, one: string, many: string) =>
  count === 1 ? `1 terminal ${one}` : `${count} terminals ${many}`;

/** Every fact the bar knows, the ones that need the person first. */
export function healthItems(input: HealthInput): HealthItem[] {
  const items: HealthItem[] = [];
  if (input.stopped > 0) {
    items.push({
      key: "stopped",
      text: `${terminals(input.stopped, "stopped", "stopped")}.`,
      attention: true,
      // There is no way to start a stopped terminal again from here yet, so the bar offers what is real: showing it.
      action: { kind: "show-stopped", label: input.stopped === 1 ? "Show it" : "Show the first one" },
    });
  }
  if (input.busy) {
    items.push({ key: "busy", text: "This computer is very busy, so things may feel slow.", attention: true });
  }
  if (input.running > 0) {
    items.push({ key: "running", text: `${terminals(input.running, "is running", "are running")}.`, attention: false });
  }
  if (input.reconnected > 0) {
    items.push({
      key: "reconnected",
      text: `${terminals(input.reconnected, "came back by itself", "came back by themselves")} after the restart. Nothing to do.`,
      attention: false,
    });
  }
  if (input.ended > 0) {
    items.push({ key: "ended", text: `${terminals(input.ended, "has ended", "have ended")}.`, attention: false });
  }
  return items;
}

/** The one line the bar shows. */
export function healthLine(items: HealthItem[]): HealthLine {
  const attention = items.filter((item) => item.attention);
  if (attention.length === 0) return { text: "Everything is running", attention: false };
  if (attention.length === 1) {
    const only = attention[0];
    return { text: only.text.replace(/\.$/, ""), attention: true, action: only.action };
  }
  return { text: `${attention.length} things need you`, attention: true };
}
