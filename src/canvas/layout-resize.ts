import { flowRows } from "./arrange";
import type { BoardItem } from "./board-item";
import type { Point, Rect } from "./geometry";
import {
  ancestorsOf,
  frameInset,
  type GroupLayout,
  type Groups,
} from "./groups";
import type { Layouts, RowLayout } from "./layout-groups";

export type Side = "left" | "right" | "top" | "bottom";
const OPPOSITE = {
  left: "right",
  right: "left",
  top: "bottom",
  bottom: "top",
} as const;

// A side of a layout group's frame being dragged, which changes its row
// width.
export interface ResizeDrag {
  type: "resize";
  id: string;
  origins: Map<BoardItem, Point>;
  // Side that follows the pointer; switches to the opposite one past
  // the middle of the smallest frame.
  side: Side;
  // From the pointer to that side at the press, along its axis.
  offset: number;
  // Frame at the press or the switch; its side opposite `side` stays.
  from: Rect;
  // Fields and rows for the pointer; null until it moves.
  layout: GroupLayout | null;
  rows: RowLayout | null;
  // Where the dragged side would be, for the ghost.
  to: number;
  // Row widths at which the rows change, narrowest first, with the
  // height each gives. Only for top and bottom.
  heights: { rowWidth: number; height: number }[];
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

// Row widths at which `rows`, laid out by `layout`, change, narrowest
// first, with the height each gives (see ResizeDrag).
export function rowHeights(rows: RowLayout, layout: GroupLayout) {
  const heights: ResizeDrag["heights"] = [];
  const { gapX, gapY } = layout;
  const sizes = rows.order.map((child) => {
    const r = rows.rects.get(child)!;
    return { width: r.right - r.left, height: r.bottom - r.top };
  });
  let rowWidth = Math.max(...sizes.map((size) => size.width));
  // Each pass pulls at least one child up a row, until all are on
  // one.
  for (;;) {
    const flow = flowRows(sizes, rowWidth, gapX, gapY, gapX);
    heights.push({ rowWidth, height: flow.height });
    if (flow.next === Infinity) break;
    rowWidth = flow.next;
  }
  return heights;
}

// Moves the dragged side to the world point `p`: sets the layout and rows
// that put it there, closest to the pointer.
export function resizeTo(
  drag: ResizeDrag,
  p: Point,
  groups: Groups,
  layouts: Layouts,
) {
  const { id, side, from } = drag;
  const fields = groups.get(id)!.layout!;
  // Padding and border.
  const inset = frameInset(groups.get(id)!.style);
  // Rows wrap by the gap in them from here on.
  const base = { ...fields, wrapGap: fields.gapX };
  const axis = side === "left" || side === "right" ? "x" : "y";
  drag.to = p[axis] + drag.offset;
  // The opposite side stays, unless in a layout group (see below).
  const anchor = from[OPPOSITE[side]];
  // Whether the side moves right or down to grow the frame.
  const forward = side === "right" || side === "bottom";
  const length = forward ? drag.to - anchor : anchor - drag.to;
  // Of the frame along the axis, what the padding and border take on both
  // sides.
  const padding = 2 * inset[axis];
  const rows = layouts.rowsOf(id)!;
  const sizes = rows.order.map((child) => {
    const r = rows.rects.get(child)!;
    return { width: r.right - r.left, height: r.bottom - r.top };
  });
  let layout: GroupLayout;
  // The frame's width or height, with the padding and border.
  let size: number;
  if (axis === "x") {
    const widest = Math.max(...sizes.map((s) => s.width));
    // All on one row.
    const { gapX, gapY } = base;
    const widestRow = flowRows(sizes, Infinity, gapX, gapY, gapX).width;
    layout = {
      ...base,
      rowWidth: clamp(length - padding, widest, widestRow),
    };
    size = flowRows(sizes, layout.rowWidth, gapX, gapY, gapX).width + padding;
  } else {
    // The narrowest rows that fit the height, or the lowest ones.
    const fit =
      drag.heights.find((h) => h.height <= length - padding) ??
      drag.heights.reduce((a, b) => (b.height < a.height ? b : a));
    size = fit.height + padding;
    layout = { ...base, rowWidth: fit.rowWidth };
  }
  // In a layout group, the outer rows place it: its top-left stays, and a
  // side dragged from the left or top grows it right or down.
  const nested = ancestorsOf(groups.get(id)!.parentId, groups).some(
    (outer) => groups.get(outer)!.layout,
  );
  const start = forward ? anchor : nested ? from[side] : anchor - size;
  // Top-left of the rows, inside the padding and border.
  const at =
    axis === "x"
      ? { x: start + inset.x, y: from.top + inset.y }
      : { x: from.left + inset.x, y: start + inset.y };
  const next = layouts.rowsOf(id, { layout, at })!;
  // Pushed past the middle of the smallest frame: the opposite side
  // follows the pointer from here, and this one stays where it is, so
  // the frame doesn't move.
  const middle = start + size / 2;
  if (forward ? drag.to < middle : drag.to > middle) {
    drag.side = OPPOSITE[side];
    drag.from = next.frame;
    resizeTo(drag, p, groups, layouts);
    return;
  }
  drag.layout = layout;
  drag.rows = next;
}
