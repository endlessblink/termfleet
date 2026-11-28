import { snapshotPreviewRows } from "../lib/snapshotPreviewRows";
import type { TerminalRuntimeStatus } from "../lib/types";
import type { TerminalPreviewEntry } from "./magicCanvasHelpers";
import { styles } from "./magicCanvasStyles";

export function TerminalMapPreview({
  title,
  meta,
  status,
  ptyCount,
  preview,
  onActivate,
  onOpen,
}: {
  title: string;
  meta?: string;
  status?: TerminalRuntimeStatus;
  ptyCount: number;
  preview?: TerminalPreviewEntry;
  onActivate: () => void;
  onOpen: () => void;
}) {
  const rows = snapshotPreviewRows(preview?.snapshot);
  const ageSeconds = preview
    ? Math.max(0, Math.round((Date.now() - preview.updatedAt) / 1000))
    : null;

  return (
    <div
      style={styles.terminalMapPreview}
      role="button"
      tabIndex={0}
      data-terminal-map-preview="state-shape"
      onMouseDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onActivate();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onActivate();
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        onActivate();
      }}
    >
      <div style={styles.terminalMapPreviewHeader}>
        <div style={{ minWidth: 0 }}>
          <div style={styles.terminalMapPreviewTitle}>{title}</div>
          <div style={styles.terminalMapPreviewMeta}>{meta ?? "No cwd"}</div>
          {/* The work activity ("Now: …") is shown once, in the node status block below;
              repeating it here was the duplicate header the cockpit showed. (TC-033) */}
        </div>
        <div style={styles.terminalMapPreviewStatus}>{status ?? "stale"}</div>
      </div>
      <div style={styles.terminalMapPreviewBody} aria-hidden="true">
        {rows.map((row, rowIndex) => (
          <div key={rowIndex} style={styles.terminalMapPreviewRow}>
            {row.segments.map((segment, segmentIndex) => (
              <span
                key={segmentIndex}
                style={{
                  ...styles.terminalMapPreviewCell,
                  color: segment.color,
                  opacity: segment.active ? 0.95 : 0.28,
                }}
              >
                {segment.text}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div style={styles.terminalMapPreviewFooter}>
        <span>
          {preview
            ? `${preview.snapshot.cols}x${preview.snapshot.rows}`
            : "waiting"}
        </span>
        <span>
          {ageSeconds === null ? `${ptyCount} PTY` : `${ageSeconds}s ago`}
        </span>
      </div>
    </div>
  );
}
