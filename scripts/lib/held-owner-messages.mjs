// S2.160 / TF-252: owner messages the admission gate held, read-only from the bot chats.
// "silent" = held and no open question to Noam about it: the state that must never exist.
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { chatStore } from "../../termcontrol/bridge/chat-store.mjs";
import { questionStates } from "../../termcontrol/bridge/question-state.mjs";

const holdReason = (row) => row?.ownerAdmission?.hold || row?.ownerAdmissionHold || null;

/** Held owner rows of one chat: { held, asked, silent }. */
export function heldOwnerCounts(rows) {
  const open = new Set(questionStates(rows).filter((s) => s.state === "pending" && !s.ambiguous && s.row.ownerHold?.entryId)
    .map((s) => s.row.ownerHold.entryId));
  let held = 0, asked = 0;
  for (const row of rows) {
    if (row?.entry !== "waiting" || row.state !== "open" || !holdReason(row)) continue;
    held += 1;
    if (open.has(row.id)) asked += 1;
  }
  return { held, asked, silent: held - asked };
}

/** Every bot under <config>/bots: [{ id, held, asked, silent }] for bots with any held row, or an { id, error }. */
export function heldOwnerMessages(botsDir) {
  if (!existsSync(botsDir)) return [];
  const out = [];
  for (const entry of readdirSync(botsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === "archived") continue;
    const dir = path.join(botsDir, entry.name);
    if (!existsSync(path.join(dir, "bot.json"))) continue;
    if (!existsSync(path.join(dir, "chat.jsonl")) && !existsSync(path.join(dir, "chat-store.json"))) continue;
    try {
      const rows = chatStore(dir).text().split("\n").filter(Boolean).map((line) => JSON.parse(line));
      const counts = heldOwnerCounts(rows);
      if (counts.held) out.push({ id: entry.name, ...counts });
    } catch (error) {
      out.push({ id: entry.name, error: String(error?.message || error).slice(0, 200) });
    }
  }
  return out;
}
