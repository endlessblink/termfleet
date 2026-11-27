// TF-230: the words the map card's existing notice line shows after a Connect press. Only what the press did and its
// result or the reason; never a promise about a later relaunch, and never a claim about a terminal the press did not open.
import type { AgentReconnectResult } from "./agentReconnect";

export const CONNECT_STARTING = "Starting…";

export function connectNotice(result: AgentReconnectResult): string | null {
  if (result.ownedElsewhere.length) {
    return "That chat is still open in another terminal — go to it there, or free it first.";
  }
  if (result.failed.length) {
    return `Could not reconnect the saved chat: ${result.failed[0].reason}`;
  }
  if (result.pendingColdRestore.length) {
    return "Could not reconnect the saved chat: the terminal service did not start it.";
  }
  if (result.resumed.length) return "Reconnected the saved chat.";
  if (result.alreadyRunning.length) return "Connected — the agent is already running here.";
  if (result.missingSession.length) {
    return "The saved conversation is no longer on this machine — a new terminal opened here.";
  }
  if (result.missingRecovery.length) {
    return "No saved chat for this terminal — a new terminal opened here.";
  }
  return null;
}

export function connectFailureNotice(reason: string): string {
  return `Could not reconnect the saved chat: ${reason}`;
}
