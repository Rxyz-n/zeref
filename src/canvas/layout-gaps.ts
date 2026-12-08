import type { Graphics } from "pixi.js";

import type { Rect } from "./geometry";
import type { RowLayout } from "./layout-groups";
import { GUIDE_COLOR } from "./snap";

// Line at the center of a hovered gap, in screen px; shorter when the gap
// is.
const GAP_HANDLE_LENGTH = 20;
const GAP_HANDLE_WIDTH = 2;
// Around the line, in screen px.
const GAP_HANDLE_OUTLINE = 1;
// zinc-100.
const GAP_HANDLE_OUTLINE_COLOR = 0xf4f4f7;
// Diagonal lines across a hovered gap, in screen px apart.
const HATCH_SPACING = 6;
const HATCH_ALPHA = 0.5;

// Space between two children in a row (`axis` "x": dragged left and right)
// or between two rows ("y"), in world coordinates.
export interface Gap {
  axis: "x" | "y";
  rect: Rect;
}

// The layout's field for the gaps along `axis`.
export const gapKey = (axis: "x" | "y") => (axis === "x" ? "gapX" : "gapY");

export // Gaps between neighbors in each row, then between each two rows across the
// rows, inside the padding, in that order.
function gapsOf(layout: RowLayout): Gap[] {
  const { order, rects, rows: rowOf } = layout;
  const gaps: Gap[] = [];
  // Box around each row's children.
  const rows: Rect[] = [];
  for (const child of order) {
    const r = rects.get(child)!;
    const row = rowOf.get(child)!;
    const box = rows[row];
    rows[row] = box
      ? {
          left: Math.min(box.left, r.left),
          top: Math.min(box.top, r.top),
          right: Math.max(box.right, r.right),
          bottom: Math.max(box.bottom, r.bottom),
        }
      : { ...r };
  }
  // As tall as the row, so it reads the same beside a shorter child.
  order.forEach((child, i) => {
    const prev = order[i - 1];
    const row = rowOf.get(child)!;
    if (!prev || rowOf.get(prev) !== row) return;
    gaps.push({
      axis: "x",
      rect: {
        left: rects.get(prev)!.right,
        top: rows[row].top,
        right: rects.get(child)!.left,
        bottom: rows[row].bottom,
      },
    });
  });
  const left = Math.min(...rows.map((row) => row.left));
  const right = Math.max(...rows.map((row) => row.right));
  for (let i = 1; i < rows.length; i++) {
    gaps.push({
      axis: "y",
      rect: { left, top: rows[i - 1].bottom, right, bottom: rows[i].top },
    });
  }
  return gaps;
}

// Draws the line at the center of the hovered gap `r`, in screen px, over
// diagonal hatching.
export function drawGapHandle(overlay: Graphics, r: Rect, axis: "x" | "y") {
  const cx = (r.left + r.right) / 2;
  const cy = (r.top + r.bottom) / 2;
  // Along the gap: across the children's sides it lies between.
  const length = Math.min(
    GAP_HANDLE_LENGTH,
    axis === "x" ? r.bottom - r.top : r.right - r.left,
  );
  const [w, h] =
    axis === "x" ? [GAP_HANDLE_WIDTH, length] : [length, GAP_HANDLE_WIDTH];
  // Diagonal hatching along lines x + y = k, under the handle. Each k is
  // a multiple of HATCH_SPACING, so the lines stay put as the gap moves.
  for (
    let k = Math.ceil((r.left + r.top) / HATCH_SPACING) * HATCH_SPACING;
    k <= r.right + r.bottom;
    k += HATCH_SPACING
  ) {
    const x0 = Math.max(r.left, k - r.bottom);
    const x1 = Math.min(r.right, k - r.top);
    if (x0 < x1) overlay.moveTo(x0, k - x0).lineTo(x1, k - x1);
  }
  overlay.stroke({ width: 1, color: GUIDE_COLOR, alpha: HATCH_ALPHA });
  // Outlined in a light color, so it reads as over the hatching, which
  // has its color. Both fully rounded.
  const radius = Math.min(w, h) / 2;
  overlay
    .roundRect(
      cx - w / 2 - GAP_HANDLE_OUTLINE,
      cy - h / 2 - GAP_HANDLE_OUTLINE,
      w + 2 * GAP_HANDLE_OUTLINE,
      h + 2 * GAP_HANDLE_OUTLINE,
      radius + GAP_HANDLE_OUTLINE,
    )
    .fill(GAP_HANDLE_OUTLINE_COLOR)
    .roundRect(cx - w / 2, cy - h / 2, w, h, radius)
    .fill(GUIDE_COLOR);
}
