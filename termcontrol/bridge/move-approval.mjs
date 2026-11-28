import fs from 'node:fs';

/**
 * Noam 1 Nov: a bot's chat moves to the conversation record only after he has approved it. The approval is one small
 * record: { approvedAt, screen, bots: ["<id>", ...] or "*" }. No record, no move.
 */
export function moveApproved(file, botId) {
  try {
    const a = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!a || !Number.isFinite(Date.parse(a.approvedAt)) || typeof a.screen !== 'string' || !a.screen) return false;
    return a.bots === '*' || (Array.isArray(a.bots) && a.bots.includes(botId));
  } catch { return false; }
}
