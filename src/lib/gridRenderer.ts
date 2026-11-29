// TC-017b — full-frame Canvas2D renderer for the headless-VT grid snapshot.
//
// Draws a backing-store canvas at device-pixel resolution: per cell, fill the
// background rect then blit the foreground glyph tile from the atlas. No diffing
// yet (TC-017c adds dirty-cell updates); this renders the whole visible grid.

import { mirrorBidiChar, rowHasRtl, rtlRunColumns, visualColumns } from "./bidiRow";
import { drawBoxGlyph, isBoxGlyph } from "./boxGlyph";
import { GlyphAtlas } from "./fontAtlas";
import type { GridCell, GridSnapshot } from "./gridSnapshot";
import { drawPowerlineGlyph, isPowerlineGlyph } from "./powerlineGlyph";

const BLANK = new Set([" ", " ", "", "\u0000"]);

function isBlank(char: string): boolean {
  return BLANK.has(char);
}

export interface RenderTheme {
  /** Default background for the whole surface, "#rrggbb". */
  background: string;
  /** Cursor color, "#rrggbb". */
  cursor: string;
  /**
   * Optional remap of the colours the Rust grid emits (xterm palette, default
   * fg/bg, lower-case "#rrggbb") onto the design palette. See lib/tokens.ts.
   */
  colorMap?: ReadonlyMap<string, string>;
  /** Selection / search-match overlay fills (any CSS colour). Defaults keep the legacy blue/amber. */
  selectionOverlay?: string;
  searchActiveOverlay?: string;
  searchMatchOverlay?: string;
}

export const DEFAULT_THEME: RenderTheme = {
  background: "#1d2022",
  cursor: "#c4ccd2",
};

/**
 * Size a canvas's backing store to the grid at the current device pixel ratio,
 * keeping the CSS box at logical cell dimensions. Returns the device-space ctx.
 */
export function sizeCanvasToGrid(
  canvas: HTMLCanvasElement,
  atlas: GlyphAtlas,
  cols: number,
  rows: number,
  dpr: number,
): CanvasRenderingContext2D {
  const cssWidth = cols * atlas.cellWidth;
  const cssHeight = rows * atlas.cellHeight;
  // Size the backing store from the SAME integer device-space cell pitch the
  // renderer uses (renderSnapshot/renderPartial round cellWidth*dpr). Sizing
  // from the unrounded product instead would make cols*round(pitch) overflow
  // ceil(cols*cellWidth*dpr) at fractional dpr, clipping the last columns.
  const cellWDev = Math.round(atlas.cellWidth * dpr);
  const cellHDev = Math.round(atlas.cellHeight * dpr);
  const deviceWidth = cols * cellWDev;
  const deviceHeight = rows * cellHDev;

  if (canvas.width !== deviceWidth) canvas.width = deviceWidth;
  if (canvas.height !== deviceHeight) canvas.height = deviceHeight;
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("could not acquire 2d context for terminal canvas");
  // Glyph tiles are pre-rasterized at device resolution and blitted 1:1, so
  // resampling must be off — smoothing would soften otherwise pixel-aligned text.
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

/**
 * Compute the cols×rows that fit a pixel box, given logical cell metrics.
 * Clamped to a sane minimum so a collapsed pane never sends a 0-size resize.
 */
export function computeGridSize(
  widthPx: number,
  heightPx: number,
  cellWidth: number,
  cellHeight: number,
): { cols: number; rows: number } {
  return {
    cols: Math.max(1, Math.floor(widthPx / cellWidth)),
    rows: Math.max(1, Math.floor(heightPx / cellHeight)),
  };
}

/**
 * Decide whether a terminal should REFLOW its grid to the node's measured size
 * or FREEZE at its current working size (TC-037 map projection).
 *
 * An interactive TUI on the operations map is normally frozen + clipped, because
 * reflowing a WIDE TUI into a SMALLER node fragments it. But that hazard is
 * shrink-only: GROWING a node gives the app more room. The freeze policy therefore
 * preserves working dimensions as lower bounds (mapNodeGridSize), while still
 * growing to fill the viewport instead of leaving a background-colored band.
 *
 * `altScreenOnMap` is true only for a real alt-screen map node. Mouse-report
 * primary-screen prompts still reflow on real node-size changes, but they must
 * not be treated as frozen projection transitions; doing that creates extra
 * resize/SIGWINCH churn and duplicates question-style prompt text.
 */
export function mapNodeLayoutMode(params: {
  altScreenOnMap: boolean;
  /**
   * The alt-screen app is known to repaint its WHOLE frame on SIGWINCH (an agent
   * TUI like OpenCode), so reflowing it is safe in both directions and freezing it
   * is the bug: the node grows and the TUI stays pinned at its old size with dead
   * space around it. Measured, not assumed — scripts/verify-opencode-tui-resize.py.
   */
  reflowSafeTui?: boolean;
}): "reflow" | "freeze" {
  // A TUI that repaints itself at the new size can never fragment, so it always
  // reflows and fills the node — what it would do in any other terminal.
  if (params.reflowSafeTui) return "reflow";
  // Freeze + clip ONLY a true full-screen ALT-SCREEN TUI (vim/htop, and any agent
  // that switches to the alternate screen). Reflowing one of those re-runs its
  // redraw at a different width and fragments it into visual wreckage — that's the
  // zellij-fragmentation reason the clip path exists.
  //
  // Everything else reflows, including PRIMARY-screen agents that merely enable
  // mouse-report (Claude/Codex inline). Primary-screen reflow is just line-rewrap,
  // which is safe — and necessary, or the grid stays frozen-small inside a larger
  // node and leaves a black band below. Gating freeze on mouse-report (too broad)
  // is exactly what regressed this.
  return params.altScreenOnMap ? "freeze" : "reflow";
}

/** Grow to cover the map viewport, without shrinking a static TUI's working grid. */
export function mapNodeGridSize(
  measured: { cols: number; rows: number },
  working: { cols: number; rows: number },
  preserveWorkingSize: boolean,
): { cols: number; rows: number } {
  return preserveWorkingSize
    ? { cols: Math.max(measured.cols, working.cols), rows: Math.max(measured.rows, working.rows) }
    : measured;
}

function resolveColors(cell: GridCell, theme: RenderTheme): { fg: string; bg: string } {
  let fg = cell.fg;
  let bg = cell.bg;
  if (cell.inverse) {
    [fg, bg] = [bg, fg];
  }
  const map = theme.colorMap;
  if (map) {
    fg = map.get(fg) ?? fg;
    bg = map.get(bg) ?? bg;
  }
  return { fg, bg };
}

function drawRow(
  ctx: CanvasRenderingContext2D,
  atlas: GlyphAtlas,
  line: GridCell[],
  row: number,
  cellW: number,
  cellH: number,
  dpr: number,
  theme: RenderTheme,
): void {
  const y = Math.round(row * cellH);
  // Clear the row band to the default background first (handles cells that
  // changed from colored back to default in a diff).
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, y, ctx.canvas.width, Math.ceil(cellH) + 1);

  for (let col = 0; col < line.length; col += 1) {
    const cell = line[col];
    const { bg } = resolveColors(cell, theme);
    const x = Math.round(col * cellW);

    // Background: only paint when it differs from the surface default, and
    // overdraw by 1px to avoid seams between device-rounded cells.
    if (bg !== theme.background) {
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, Math.ceil(cellW) + 1, Math.ceil(cellH) + 1);
    }
  }

  // S2.89 / S2.91: right-to-left text is drawn in visual order; directional
  // brackets inside RTL runs are mirrored while each cell keeps its logical column.
  const chars = line.map((c) => c.c);
  const hasRtl = rowHasRtl(chars);
  const visual = hasRtl ? visualColumns(chars) : null;
  const rtlMask = hasRtl ? rtlRunColumns(chars) : null;

  for (let col = 0; col < line.length; col += 1) {
    const cell = line[col];
    const { fg } = resolveColors(cell, theme);
    const x = Math.round((visual ? visual[col] : col) * cellW);

    if (!isBlank(cell.c)) {
      const glyph = rtlMask?.[col] ? mirrorBidiChar(cell.c) : cell.c;
      const cp = glyph.codePointAt(0) ?? 0;
      // Box-drawing / block elements draw geometrically so borders tile with no
      // sub-pixel gaps; everything else blits from the glyph atlas.
      if (isBoxGlyph(cp) && drawBoxGlyph(ctx, cp, x, y, cellW, cellH, fg)) {
        // handled
      } else if (isPowerlineGlyph(cp) && drawPowerlineGlyph(ctx, cp, x, y, cellW, cellH, fg)) {
        // handled
      } else {
        const widthCells = cell.wide ? 2 : 1;
        const tile = atlas.tile(glyph, fg, Boolean(cell.bold), Boolean(cell.italic), widthCells);
        ctx.drawImage(tile.source as CanvasImageSource, tile.sx, tile.sy, tile.width, tile.height, x, y, tile.width, tile.height);
      }
    }

    if (cell.underline) {
      ctx.fillStyle = fg;
      const widthCells = cell.wide ? 2 : 1;
      ctx.fillRect(
        x,
        y + Math.round(cellH * 0.9),
        Math.ceil(cellW * widthCells),
        Math.max(1, Math.round(dpr)),
      );
    }
  }
}

function drawCursor(
  ctx: CanvasRenderingContext2D,
  snapshot: GridSnapshot,
  cellW: number,
  cellH: number,
  dpr: number,
  theme: RenderTheme,
): void {
  if (!snapshot.cursorVisible || snapshot.displayOffset > 0) return;
  const cx = Math.round(snapshot.cursor.col * cellW);
  const cy = Math.round(snapshot.cursor.line * cellH);
  ctx.fillStyle = theme.cursor;
  // Bar cursor (2 device px wide), matching the xterm "bar" style in use.
  ctx.fillRect(cx, cy, Math.max(2, Math.round(2 * dpr)), Math.ceil(cellH));
}

/** Render the full snapshot into a device-space 2D context. */
export function renderSnapshot(
  ctx: CanvasRenderingContext2D,
  atlas: GlyphAtlas,
  snapshot: GridSnapshot,
  dpr: number,
  theme: RenderTheme = DEFAULT_THEME,
): void {
  // Round the device-space cell pitch to whole pixels. cellWidth/cellHeight are
  // integer CSS px, but at fractional dpr (1.5/2.25 under display scaling) the
  // raw product is fractional, and drawRow's Math.round(col*cellW) then lands
  // glyph tiles on uneven pixel boundaries — adjacent tiles bleed and the text
  // reads blurry. Integer pitch makes the grid pixel-exact at any dpr (tiles are
  // rasterized at device res and blitted 1:1 with smoothing off).
  const cellW = Math.round(atlas.cellWidth * dpr);
  const cellH = Math.round(atlas.cellHeight * dpr);

  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  for (let row = 0; row < snapshot.cells.length; row += 1) {
    drawRow(ctx, atlas, snapshot.cells[row], row, cellW, cellH, dpr, theme);
  }
  drawCursor(ctx, snapshot, cellW, cellH, dpr, theme);
}

/** Re-render only the given row indices, then the cursor (TC-017c diff path). */
export function renderPartial(
  ctx: CanvasRenderingContext2D,
  atlas: GlyphAtlas,
  snapshot: GridSnapshot,
  rows: Iterable<number>,
  dpr: number,
  theme: RenderTheme = DEFAULT_THEME,
): void {
  // Integer device-space pitch — see renderSnapshot for why fractional dpr blurs.
  const cellW = Math.round(atlas.cellWidth * dpr);
  const cellH = Math.round(atlas.cellHeight * dpr);

  for (const row of rows) {
    if (row >= 0 && row < snapshot.cells.length) {
      drawRow(ctx, atlas, snapshot.cells[row], row, cellW, cellH, dpr, theme);
    }
  }
  drawCursor(ctx, snapshot, cellW, cellH, dpr, theme);
}
