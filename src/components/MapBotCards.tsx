import { useEffect, useState } from "react";
import type { CanvasNode } from "../lib/types";
import { HELPER_TERMINAL_COLOR } from "../lib/childTerminals";

// R1-5 (rebuild stage 1, design D approved by Noam 9 Dec 2026): each bot on the new base (agentd) shows on the map
// as a small card with one plain line saying what it is doing now. agentd writes agent-status/agentd-cards.json;
// the app reads it through the existing side-file command, so no new channel is needed.

export type BotCardKind = "working" | "needs-you" | "stalled" | "failed" | "idle";
export interface BotHelper { pane: string; title: string; provider?: string; startedAt?: number }
export interface BotCard {
  id: string; name: string; engine?: string; kind: BotCardKind; line: string;
  steps: number; startedAt: number | null; since: number | null; usedPercent: number | null;
  helpers?: BotHelper[]; chat: string;
}
export interface PlacedBotCard { card: BotCard; x: number; y: number; link: { x1: number; y1: number; x2: number; y2: number } | null }

export const BOT_CARD_WIDTH = 380;
const STACK_GAP = 28;
const BELOW_GAP = 48;
const CARD_HEIGHT = 112;

const hasTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>);

/** "terminal-<tab uuid>-<pane>" → the map card of that terminal, if it is on the map. */
function helperNode(card: BotCard, nodes: CanvasNode[]): CanvasNode | null {
  for (const helper of [...(card.helpers ?? [])].reverse()) {
    const tab = /^terminal-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-/.exec(helper.pane)?.[1];
    const node = tab ? nodes.find((n) => n.type === "terminal" && n.terminalTabId === tab) : undefined;
    if (node) return node;
  }
  return null;
}

/**
 * Where each bot card sits: under the terminal helper it started (with a dashed link), otherwise in a column to the
 * right of everything on the map. Placement is derived, never stored, so tidy/arrange code is untouched.
 */
export function placeBotCards(cards: BotCard[], nodes: CanvasNode[]): PlacedBotCard[] {
  const right = nodes.length ? Math.max(...nodes.map((n) => n.x + n.width)) + 80 : 80;
  let columnY = nodes.length ? Math.min(...nodes.map((n) => n.y)) : 80;
  return cards.map((card) => {
    const node = helperNode(card, nodes);
    if (node) {
      const x = node.x;
      const y = node.y + node.height + BELOW_GAP;
      return { card, x, y, link: { x1: node.x + node.width / 2, y1: node.y + node.height, x2: x + BOT_CARD_WIDTH / 2, y2: y } };
    }
    const placed = { card, x: right, y: columnY, link: null };
    columnY += CARD_HEIGHT + STACK_GAP;
    return placed;
  });
}

function elapsed(from: number | null, now: number): string {
  if (!from) return "";
  const s = Math.max(0, Math.round((now - from) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function agoHebrew(from: number | null, now: number): string {
  if (!from) return "";
  const m = Math.round((now - from) / 60000);
  if (m < 1) return "עכשיו";
  if (m < 60) return m === 1 ? "לפני דקה" : `לפני ${m} דקות`;
  const h = Math.round(m / 60);
  return h === 1 ? "לפני שעה" : `לפני ${h} שעות`;
}

const DOT: Record<BotCardKind, string> = {
  working: "var(--accent-success)", "needs-you": "var(--accent-fill)", stalled: "var(--accent-warning)",
  failed: "var(--accent-danger)", idle: "var(--text-tertiary)",
};

/** The one line under the name: what it does now, what it waits for, or when it last answered. */
export function cardLine(card: BotCard, now: number): string {
  if (card.kind === "idle") return card.line && card.line !== "מוכן" ? card.line : card.since ? `ענה לך ${agoHebrew(card.since, now)}` : "פנוי";
  if (card.kind === "failed") return card.line || "הבוט נתקע. פתח את הצ'אט כדי לנסות שוב";
  return card.line || (card.kind === "working" ? "עובד" : "");
}

export function BotCardView({ card, now, onOpen }: { card: BotCard; now: number; onOpen?: (card: BotCard) => void }) {
  const needsYou = card.kind === "needs-you";
  const idle = card.kind === "idle";
  const meta = needsYou ? "needs you" : card.kind === "working" ? [card.engine, elapsed(card.startedAt, now)].filter(Boolean).join(" · ")
    : idle && card.usedPercent !== null ? `${Math.max(0, 100 - card.usedPercent)}% left` : card.engine ?? "";
  const filled = Math.min(card.steps, 3);
  return (
    <button
      type="button"
      data-testid="map-bot-card"
      data-bot-kind={card.kind}
      title={`${card.name}: open the chat`}
      onClick={() => onOpen?.(card)}
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        width: BOT_CARD_WIDTH, boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 10,
        padding: "14px 16px", borderRadius: 12, textAlign: "start", cursor: "pointer", font: "inherit",
        fontFamily: "var(--font-ui)", color: "var(--text-primary)",
        border: `1px solid ${needsYou ? "color-mix(in srgb, var(--accent-fill) 45%, transparent)" : "var(--border-default)"}`,
        background: needsYou ? "color-mix(in srgb, var(--accent-fill) 10%, var(--surface-raised))" : idle ? "var(--surface-panel)" : "var(--surface-raised)",
        boxShadow: "0 8px 24px rgba(0,0,0,.35)",
      }}
    >
      <span dir="ltr" style={{ display: "flex", alignItems: "center", gap: 10, width: "100%" }}>
        <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, flex: "none", background: DOT[card.kind] }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: idle ? "var(--text-secondary)" : undefined }}>{card.name}</span>
        <span style={{ fontSize: 12, color: needsYou ? "var(--accent-fill)" : "var(--text-tertiary)", whiteSpace: "nowrap" }}>{meta}</span>
      </span>
      <span dir="rtl" style={{ fontSize: 15, lineHeight: 1.4, color: idle ? "var(--text-secondary)" : undefined, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cardLine(card, now)}</span>
      {card.kind === "working" && card.steps > 0 && (
        <span aria-hidden="true" style={{ display: "flex", gap: 4, width: "100%" }}>
          {[0, 1, 2].map((i) => <span key={i} style={{ flex: 1, height: 3, borderRadius: 2, background: i < filled ? "var(--accent-success)" : "var(--border-default)" }} />)}
        </span>
      )}
    </button>
  );
}

async function openChat(card: BotCard) {
  try {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(card.chat);
  } catch {
    window.open(card.chat, "_blank", "noopener");
  }
}

/** Reads the agentd card file every few seconds and draws the cards inside the map's moving stage. */
export function MapBotCards({ nodes }: { nodes: CanvasNode[] }) {
  const [cards, setCards] = useState<BotCard[]>([]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!hasTauriRuntime()) return;
    let alive = true;
    const load = async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      try {
        const raw = await invoke<string | null>("agent_status_read_sidecar", { fileName: "agentd-cards.json" });
        const next = raw ? (JSON.parse(raw).agents as BotCard[]) : [];
        if (alive) { setCards(Array.isArray(next) ? next : []); setNow(Date.now()); }
      } catch { /* the cards come back on the next look */ }
    };
    load();
    const timer = window.setInterval(load, 3000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);
  return <BotCardsLayer placed={placeBotCards(cards, nodes)} now={now} onOpen={openChat} />;
}

export function BotCardsLayer({ placed, now, onOpen }: { placed: PlacedBotCard[]; now: number; onOpen?: (card: BotCard) => void }) {
  return (
    <>
      {placed.map(({ card, x, y, link }) => (
        <div key={card.id} data-testid="map-bot-card-slot" style={{ position: "absolute", left: x, top: y, zIndex: 2 }}>
          <BotCardView card={card} now={now} onOpen={onOpen} />
          {link && (
            <svg aria-hidden="true" data-testid="map-bot-card-link" width={Math.abs(link.x2 - link.x1) + 4} height={Math.abs(link.y2 - link.y1)}
              style={{ position: "absolute", left: Math.min(link.x1, link.x2) - x - 2, top: link.y1 - y, overflow: "visible", pointerEvents: "none" }}>
              <line x1={link.x1 - Math.min(link.x1, link.x2) + 2} y1={0} x2={link.x2 - Math.min(link.x1, link.x2) + 2} y2={link.y2 - link.y1}
                stroke={HELPER_TERMINAL_COLOR} strokeOpacity={0.7} strokeWidth={1.5} strokeDasharray="4 4" />
            </svg>
          )}
        </div>
      ))}
    </>
  );
}
