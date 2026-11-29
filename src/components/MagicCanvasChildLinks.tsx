import { HELPER_TERMINAL_COLOR } from "../lib/childTerminals";
import { styles } from "./magicCanvasStyles";

const CHILD_LINK_PAD = 24;

export interface MagicCanvasChildLink {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function MagicCanvasChildLinks({ links }: { links: MagicCanvasChildLink[] }) {
  return (
    <>
      {links.map((link) => {
        // One small SVG per link, sized to the link itself: a single
        // map-wide SVG made every drag frame repaint far more than the line.
        const left = Math.min(link.x1, link.x2) - CHILD_LINK_PAD;
        const top = Math.min(link.y1, link.y2) - CHILD_LINK_PAD;
        return (
          <svg
            key={link.id}
            data-testid="canvas-child-link"
            data-child-tab-id={link.id}
            aria-hidden="true"
            width={Math.abs(link.x2 - link.x1) + CHILD_LINK_PAD * 2}
            height={Math.abs(link.y2 - link.y1) + CHILD_LINK_PAD * 2}
            style={{ ...styles.childLink, left, top }}
          >
            <line
              x1={link.x1 - left}
              y1={link.y1 - top}
              x2={link.x2 - left}
              y2={link.y2 - top}
              stroke={HELPER_TERMINAL_COLOR}
              strokeOpacity={0.9}
              strokeWidth={3}
              strokeDasharray="10 8"
              vectorEffect="non-scaling-stroke"
            />
            {[
              [link.x1, link.y1],
              [link.x2, link.y2],
            ].map(([cx, cy], index) => (
              <g key={index} data-testid="canvas-child-link-dot">
                <circle cx={cx - left} cy={cy - top} r={9} fill="var(--surface-sunken)" />
                <circle cx={cx - left} cy={cy - top} r={6} fill={HELPER_TERMINAL_COLOR} />
              </g>
            ))}
          </svg>
        );
      })}
    </>
  );
}
