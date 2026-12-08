import { blockBounds, type Block } from "./item-edits";

// Gap between arranged items, as a share of their median height. Relative to
// the items, not the screen, so the layout is the same at any zoom and looks
// alike for small and full-size images.
export const GAP_RATIO = 0.03;

// Tidy up's gap without a grid, from the items' heights.
export function gapOf(heights: number[]) {
  const sorted = [...heights].sort((a, b) => b - a);
  return sorted[Math.floor(sorted.length / 2)] * GAP_RATIO;
}

// Whether a row reaching `end` passes `rowWidth`. Not by less than float
// error: moving a layout group recomputes its children's widths from their
// new coordinates, a hair off, and a row width set to exactly fit a row
// (as dragging a side does) would then wrap it.
const passes = (end: number, rowWidth: number) => end > rowWidth * (1 + 1e-9);

export interface Size {
  width: number;
  height: number;
}

// Rows of boxes in the given order, each filled left to right. A box starts
// a new row once the row's boxes plus `wrapGap` after each would pass
// `rowWidth`, or the widest box when that is wider, so rows fill the frame
// it widens (a text grown past the row width); boxes are then placed
// `gapX` apart in a row, and rows `gapY` apart. With `gridSize`, every
// length is rounded up to whole cells, so each box starts on a grid line.
// Returns each box's top-left from the layout's, its row, the layout's size,
// and the smallest row width past `rowWidth` that would pull a box up a row
// (Infinity with one row).
export function flowRows(
  sizes: Size[],
  rowWidth: number,
  gapX: number,
  gapY: number,
  wrapGap: number,
  gridSize = 0,
) {
  const cells = (length: number) =>
    gridSize ? Math.ceil(length / gridSize) * gridSize : length;
  rowWidth = sizes.reduce((most, size) => Math.max(most, size.width), rowWidth);
  const at: { x: number; y: number; row: number }[] = [];
  let x = 0;
  // Where the next box would start, by `wrapGap`.
  let wrapX = 0;
  let y = 0;
  let row = 0;
  let rowHeight = 0;
  let width = 0;
  let next = Infinity;
  for (const size of sizes) {
    if (wrapX > 0 && passes(wrapX + size.width, rowWidth)) {
      next = Math.min(next, wrapX + size.width);
      x = 0;
      wrapX = 0;
      y += cells(rowHeight) + gapY;
      row++;
      rowHeight = 0;
    }
    at.push({ x, y, row });
    width = Math.max(width, x + size.width);
    x += cells(size.width) + gapX;
    wrapX += cells(size.width) + wrapGap;
    rowHeight = Math.max(rowHeight, size.height);
  }
  return { at, width, height: y + rowHeight, next };
}

// Packs `items` into rows, tallest first, each row filled left to right and
// topped up with the tallest items that still fit, from the top-left corner
// of their bounding box. Moves the items in place.
// Each item moves as a whole, by its frame: a group's grows by its padding
// and border.
// `tight` leaves no gap between them. With `gridSize`, the layout's
// top-left lands on a grid line; unless tight, so does every item's, and
// the gap is one cell. Tight keeps items flush, so only the whole layout
// snaps. Returns the items in the order placed, the
// row width, the gap and the top-left.
export function arrangeItems(items: Block[], tight: boolean, gridSize = 0) {
  // Rounds a length up to whole grid cells, so the next item starts on a
  // line. Not when tight, which would leave gaps.
  const cellSize = tight ? 0 : gridSize;
  const cells = (length: number) =>
    cellSize ? Math.ceil(length / cellSize) * cellSize : length;
  const boxes = items.map((item) => {
    const bounds = item.frame ?? blockBounds(item.images);
    return {
      item,
      bounds,
      width: bounds.right - bounds.left,
      height: bounds.bottom - bounds.top,
    };
  });
  // Stable, so items of the same height keep their order.
  boxes.sort((a, b) => b.height - a.height);
  const gap = tight ? 0 : gridSize || gapOf(boxes.map((box) => box.height));
  const area = boxes.reduce(
    (sum, box) => sum + (cells(box.width) + gap) * (cells(box.height) + gap),
    0,
  );
  // About 1.45 times as wide as tall overall, to suit a landscape screen,
  // and never narrower than the widest item.
  const rowWidth = Math.max(
    Math.sqrt(area) * 1.45,
    ...boxes.map((box) => box.width),
  );
  // Fills each row as far as it goes, so rows end flush on the right: a row
  // starts with the tallest box left, then takes the tallest box left that
  // still fits, until none does. Wraps as `flowRows` does, so it lays the
  // boxes out in these same rows.
  const rest = [...boxes];
  const placed: typeof boxes = [];
  while (rest.length) {
    let used = 0;
    for (let i = 0; i < rest.length;) {
      if (used > 0 && passes(used + rest[i].width, rowWidth)) {
        i++;
        continue;
      }
      used += cells(rest[i].width) + gap;
      placed.push(...rest.splice(i, 1));
    }
  }

  const originLeft = Math.min(...boxes.map((box) => box.bounds.left));
  const originTop = Math.min(...boxes.map((box) => box.bounds.top));
  const left = gridSize
    ? Math.round(originLeft / gridSize) * gridSize
    : originLeft;
  const top = gridSize
    ? Math.round(originTop / gridSize) * gridSize
    : originTop;
  const { at } = flowRows(placed, rowWidth, gap, gap, gap, cellSize);
  placed.forEach((box, i) => {
    for (const image of box.item.images) {
      image.x += left + at[i].x - box.bounds.left;
      image.y += top + at[i].y - box.bounds.top;
    }
  });
  return { order: placed.map((box) => box.item), rowWidth, gap, left, top };
}
