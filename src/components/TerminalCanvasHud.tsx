import type { ClipboardEvent, FormEvent, KeyboardEvent, RefObject } from "react";

export interface TerminalCanvasHudState {
  cols: number;
  rows: number;
  pxW: number;
  pxH: number;
  boxW: number;
  boxH: number;
  alt: boolean;
  mouse: boolean;
  layout: string;
  off: number;
  ty: number;
  frame: string;
  whN: number;
  whKind: string;
  clip: string;
}

export function TerminalCanvasDebugHud({
  enabled,
  hud,
}: {
  enabled: boolean;
  hud: TerminalCanvasHudState;
}) {
  if (!enabled) return null;
  // Red-flag the bug: an alt-screen TUI that is NOT frozen is being
  // reflowed/clipped wrong — that's the fragmentation/wreckage.
  const danger = hud.alt && hud.layout !== "freeze" && hud.layout !== "-";
  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        top: 2,
        left: 2,
        zIndex: 20,
        padding: "2px 6px",
        background: danger ? "rgba(120,0,0,0.82)" : "rgba(0,0,0,0.74)",
        color: danger ? "#ff8a8a" : "#46d369",
        font: "11px/1.35 monospace",
        pointerEvents: "none",
        whiteSpace: "pre",
        borderRadius: 3,
      }}
    >
      {`${hud.cols}x${hud.rows} grid · ${hud.pxW}x${hud.pxH}px · box ${hud.boxW}x${hud.boxH}\n` +
        `alt:${hud.alt ? "Y" : "n"} mouse:${hud.mouse ? "Y" : "n"} · layout:${hud.layout} · off:${hud.off} ty:${hud.ty} · ${hud.frame}\n` +
        `wheel#${hud.whN} ${hud.whKind} · clip ${hud.clip}`}
    </div>
  );
}

export function TerminalCanvasInputOverlay({
  inputRef,
  sessionId,
  onKeyDown,
  onPaste,
  onInput,
  onFocus,
  onBlur,
}: {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  sessionId: string;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  onInput: (event: FormEvent<HTMLTextAreaElement>) => void;
  onFocus: () => void;
  onBlur: () => void;
}) {
  return (
    <textarea
      ref={inputRef}
      className="terminal-canvas-input"
      data-terminal-session-id={sessionId}
      aria-label="Terminal input"
      autoCapitalize="off"
      autoCorrect="off"
      autoComplete="off"
      spellCheck={false}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onInput={onInput}
      onFocus={onFocus}
      onBlur={onBlur}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        margin: 0,
        padding: 0,
        border: "none",
        outline: "none",
        resize: "none",
        background: "transparent",
        color: "transparent",
        caretColor: "transparent",
        // Keep it interactive but invisible; it owns keyboard focus.
        opacity: 0,
        overflow: "hidden",
        whiteSpace: "pre",
      }}
    />
  );
}
