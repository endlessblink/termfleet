import type { RefObject } from "react";
import { presentTerminalAttachFailure, type TerminalAttachFailure } from "../lib/terminalAttachState";
import { useWorkspaceStore } from "../stores/workspace";
import { FONT_FAMILY } from "./terminalCanvasHelpers";

export interface TerminalCanvasOverlaysProps {
  searchOpen: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  searchMatchesLength: number;
  activeSearchIndex: number;
  searchCaseSensitive: boolean;
  toggleSearchCaseSensitive: () => void;
  closeSearch: () => void;
  navigateSearch: (direction: 1 | -1) => void;
  attachFailure: TerminalAttachFailure | null;
  onRetryAttach: () => void;
  onStartFreshShell?: () => void;
  onRemoveCard?: () => void;
  mapProjection?: boolean;
  feedNotice: string | null;
}

export function TerminalCanvasSearchBar({
  searchOpen,
  searchInputRef,
  searchQuery,
  setSearchQuery,
  searchMatchesLength,
  activeSearchIndex,
  searchCaseSensitive,
  toggleSearchCaseSensitive,
  closeSearch,
  navigateSearch,
}: Pick<
  TerminalCanvasOverlaysProps,
  | "searchOpen"
  | "searchInputRef"
  | "searchQuery"
  | "setSearchQuery"
  | "searchMatchesLength"
  | "activeSearchIndex"
  | "searchCaseSensitive"
  | "toggleSearchCaseSensitive"
  | "closeSearch"
  | "navigateSearch"
>) {
  if (!searchOpen) return null;
  return (
    <div
      role="search"
      aria-label="Find in terminal"
      data-testid="terminal-buffer-search"
      onPointerDown={(event) => event.stopPropagation()}
      style={{
        position: "absolute",
        top: 8,
        right: 8,
        zIndex: 30,
        display: "flex",
        alignItems: "center",
        gap: 4,
        padding: "5px 6px",
        border: "1px solid transparent",
        borderRadius: 7,
        background: "rgba(23, 27, 30, 0.96)",
        boxShadow: "0 10px 28px rgba(0,0,0,0.36)",
        color: "#d8dce0",
        fontFamily: FONT_FAMILY,
        fontSize: 12,
      }}
    >
      <input
        ref={searchInputRef}
        aria-label="Search terminal buffer"
        value={searchQuery}
        onChange={(event) => setSearchQuery(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") {
            event.preventDefault();
            closeSearch();
          } else if (event.key === "Enter") {
            event.preventDefault();
            navigateSearch(event.shiftKey ? -1 : 1);
          }
        }}
        placeholder="Find in terminal"
        style={{
          width: 190,
          border: 0,
          background: "transparent",
          color: "inherit",
          font: "inherit",
        }}
      />
      <span
        data-testid="terminal-buffer-search-count"
        aria-live="polite"
        style={{ minWidth: 40, textAlign: "center", color: "#9ba3aa" }}
      >
        {searchMatchesLength > 0 ? `${activeSearchIndex + 1}/${searchMatchesLength}` : "0/0"}
      </span>
      <button
        type="button"
        aria-label="Match case"
        aria-pressed={searchCaseSensitive}
        onClick={toggleSearchCaseSensitive}
        style={{
          color: searchCaseSensitive ? "var(--accent-live)" : "#9ba3aa",
          background: "transparent",
          border: 0,
          font: "inherit",
          cursor: "pointer",
        }}
      >
        Aa
      </button>
      <button
        type="button"
        aria-label="Previous terminal match"
        onClick={() => navigateSearch(-1)}
        disabled={searchMatchesLength === 0}
        style={{ color: "inherit", background: "transparent", border: 0, cursor: "pointer" }}
      >
        ↑
      </button>
      <button
        type="button"
        aria-label="Next terminal match"
        onClick={() => navigateSearch(1)}
        disabled={searchMatchesLength === 0}
        style={{ color: "inherit", background: "transparent", border: 0, cursor: "pointer" }}
      >
        ↓
      </button>
      <button
        type="button"
        aria-label="Close terminal search"
        onClick={closeSearch}
        style={{ color: "#9ba3aa", background: "transparent", border: 0, cursor: "pointer" }}
      >
        ×
      </button>
    </div>
  );
}

export function TerminalCanvasStatusOverlay({
  attachFailure,
  onRetryAttach,
  onStartFreshShell,
  onRemoveCard,
  mapProjection,
  feedNotice,
}: Pick<
  TerminalCanvasOverlaysProps,
  "attachFailure" | "onRetryAttach" | "onStartFreshShell" | "onRemoveCard" | "mapProjection" | "feedNotice"
>) {
  if (attachFailure) {
    const view = presentTerminalAttachFailure(attachFailure);
    const subtitle =
      view.declaresStopped && mapProjection
        ? "Start a fresh shell here, or remove this card from the map."
        : view.subtitle;
    const primaryLabel =
      view.declaresStopped && onStartFreshShell ? "Start terminal" : "Try again";
    const primaryAction =
      view.declaresStopped && onStartFreshShell ? onStartFreshShell : onRetryAttach;
    return (
      <div
        className="terminal-canvas-error terminal-canvas-unreachable"
        role="status"
        data-attach-stage={attachFailure.stage}
        data-session-live={String(attachFailure.sessionLiveInDaemon)}
        title={`${view.stageLabel}: ${attachFailure.detail}`}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 15,
          display: "grid",
          placeItems: "center",
          background: "var(--surface-base)",
          fontFamily: "var(--font-ui)",
        }}
      >
        <div
          style={{
            display: "grid",
            justifyItems: "center",
            gap: 12,
            maxWidth: 360,
            textAlign: "center",
          }}
        >
          <span
            aria-hidden="true"
            style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--state-waiting)" }}
          />
          <span style={{ fontSize: 15, fontWeight: 500, color: "var(--text-primary)" }}>
            {view.title}
          </span>
          <span style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: "20px" }}>
            {subtitle}
          </span>
          <span style={{ fontSize: 11, color: "var(--text-muted, var(--text-secondary))", opacity: 0.8 }}>
            {view.stageLabel}
          </span>
          {view.canRetry ? (
            <button
              type="button"
              data-testid="terminal-unreachable-try-again"
              onClick={primaryAction}
              style={{
                height: 32,
                padding: "0 14px",
                border: "1px solid var(--btn-primary-border)",
                borderRadius: 8,
                background: "var(--btn-primary-bg)",
                color: "var(--btn-primary-fg)",
                font: "inherit",
                fontSize: 13,
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              {primaryLabel}
            </button>
          ) : null}
          {mapProjection && onRemoveCard ? (
            <button
              type="button"
              data-testid="terminal-unreachable-remove-card"
              onClick={onRemoveCard}
              style={{
                height: 32,
                padding: "0 14px",
                border: "1px solid var(--border-strong)",
                borderRadius: 8,
                background: "transparent",
                color: "var(--text-primary)",
                font: "inherit",
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              Remove card
            </button>
          ) : (
            <button
              type="button"
              data-testid="terminal-unreachable-back-to-map"
              onClick={() => {
                useWorkspaceStore.getState().exitImmersiveTerminal();
                useWorkspaceStore.getState().setWorkspaceMode("canvas");
              }}
              style={{
                height: 32,
                padding: "0 14px",
                border: "1px solid var(--border-strong)",
                borderRadius: 8,
                background: "transparent",
                color: "var(--text-primary)",
                font: "inherit",
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              Back to map
            </button>
          )}
        </div>
      </div>
    );
  }
  if (!feedNotice) return null;
  return (
    <div
      className="terminal-canvas-error"
      data-testid="terminal-feed-status"
      role="status"
      title={feedNotice}
      style={{
        position: "absolute",
        top: 10,
        left: 10,
        right: 10,
        display: "flex",
        alignItems: "flex-start",
        padding: "8px 10px",
        border: "1px solid transparent",
        borderRadius: 6,
        color: "var(--accent-danger)",
        background: "rgba(29, 32, 34, 0.88)",
        fontFamily: FONT_FAMILY,
        fontSize: 12,
        pointerEvents: "none",
        whiteSpace: "pre-wrap",
      }}
    >
      {feedNotice}
    </div>
  );
}
