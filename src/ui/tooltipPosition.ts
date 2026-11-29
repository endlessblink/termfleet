export interface TooltipRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface TooltipSize {
  width: number;
  height: number;
}

export interface TooltipViewport {
  width: number;
  height: number;
}

export interface ComputedTooltipPosition {
  left: number;
  top: number;
  placement: "above" | "below";
}

export function computeTooltipPosition({
  triggerRect,
  tooltipSize,
  viewport,
  gap = 6,
  margin = 8,
}: {
  triggerRect: TooltipRect;
  tooltipSize: TooltipSize;
  viewport: TooltipViewport;
  gap?: number;
  margin?: number;
}): ComputedTooltipPosition {
  const idealLeft = triggerRect.left + triggerRect.width / 2 - tooltipSize.width / 2;
  const maxLeft = Math.max(margin, viewport.width - margin - tooltipSize.width);
  const left = Math.round(Math.min(Math.max(idealLeft, margin), maxLeft));

  const aboveTop = triggerRect.top - gap - tooltipSize.height;
  const belowTop = triggerRect.bottom + gap;
  const fitsAbove = aboveTop >= margin;
  const fitsBelow = belowTop + tooltipSize.height <= viewport.height - margin;

  let placement: "above" | "below" = "above";
  let rawTop = aboveTop;
  if (!fitsAbove && (fitsBelow || triggerRect.top < viewport.height - triggerRect.bottom)) {
    placement = "below";
    rawTop = belowTop;
  }

  const maxTop = Math.max(margin, viewport.height - margin - tooltipSize.height);
  const top = Math.round(Math.min(Math.max(rawTop, margin), maxTop));

  return { left, top, placement };
}
