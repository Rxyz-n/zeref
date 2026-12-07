import { flowRows } from "./arrange";
import type { BoardItem } from "./board-item";
import { BoardText } from "./board-text";
import { boundsOfRects, type Point, type Rect } from "./geometry";
import {
  ancestorsOf,
  childrenOf,
  frameInset,
  groupFrames,
  type GroupLayout,
  type Groups,
  type GroupStyle,
} from "./groups";
import { blockBounds } from "./item-edits";
import { poseOf, type ItemPose } from "./item-tween";

// Lengths closer than this, relative to them, count as the same: moving a
// group adds the same float to every child, with rounding.
const EPSILON = 1e-6;

// Where a layout group's rows put its children.
export interface RowLayout {
  // Each child's box, by id, topmost first.
  order: string[];
  rects: Map<string, Rect>;
  rows: Map<string, number>;
  // The group's frame: the box around them all, grown by its padding.
  frame: Rect;
}

// A layout group as last laid out: the top-left of its rows, each child's
// box, the box around each child's images alone, which a scale changes in
// proportion where a group child's padding stays, and each image's own
// scale, which a rotation doesn't change.
interface Placed {
  left: number;
  top: number;
  boxes: Map<string, Rect>;
  inner: Map<string, Rect>;
  scales: Map<BoardItem, number>;
}

// Keeps the layout groups' children in rows (see GroupLayout). `relayout`
// runs before every commit: whatever changed (a child added, removed,
// reordered, resized, a gap), the rows flow again. Each group stays where
// it was last laid out (`remember`), at the top-left of its rows, inside
// its padding; moved as a whole, it stays where it was moved to; scaled as
// a whole, its gaps scale too, and its padding stays.
export function createLayouts(images: BoardItem[], groups: Groups) {
  let placed = new Map<string, Placed>();
  // Images `relayout` moved and where they were before, until the caller
  // takes them to slide them there.
  let moved = new Map<BoardItem, ItemPose>();

  // Images of each layout group's children: by group id, then child id.
  const blocksOf = () => {
    const blocks = new Map<string, Map<string, BoardItem[]>>();
    for (const image of images) {
      let child = image.id;
      for (const id of ancestorsOf(image.parentId, groups)) {
        if (groups.get(id)!.layout) {
          let children = blocks.get(id);
          if (!children) blocks.set(id, (children = new Map()));
          const list = children.get(child);
          if (list) list.push(image);
          else children.set(child, [image]);
        }
        child = id;
      }
    }
    return blocks;
  };

  // Box of a child of a layout group, from its images: a group's frame (see
  // groupFrames), an image's own box.
  const boxOf = (child: string, list: BoardItem[]) =>
    groups.has(child)
      ? groupFrames(list, groups).get(child)!
      : blockBounds(list);

  // Children of the group with `id`, topmost first: the order of its rows.
  const orderOf = (id: string) =>
    (childrenOf(images, groups).get(id) ?? []).toReversed();

  // Layout groups, innermost first, so an outer one lays out the boxes the
  // inner ones end up with.
  const layoutGroups = () =>
    [...groups.values()]
      .filter((group) => group.layout)
      .map((group) => ({
        group,
        depth: ancestorsOf(group.parentId, groups).length,
      }))
      .sort((a, b) => b.depth - a.depth)
      .map(({ group }) => group);

  // Rows of `layout` from `at` for children of `sizes`, by id, in `order`,
  // in a frame with `style`'s padding and border.
  const rowsOf = (
    layout: GroupLayout,
    style: GroupStyle,
    at: Point,
    order: string[],
    sizes: Map<string, { width: number; height: number }>,
  ): RowLayout => {
    const flow = flowRows(
      order.map((id) => sizes.get(id)!),
      layout.rowWidth,
      layout.gapX,
      layout.gapY,
      layout.wrapGap,
    );
    const rects = new Map<string, Rect>();
    const rows = new Map<string, number>();
    order.forEach((id, i) => {
      const { width, height } = sizes.get(id)!;
      const left = at.x + flow.at[i].x;
      const top = at.y + flow.at[i].y;
      rects.set(id, { left, top, right: left + width, bottom: top + height });
      rows.set(id, flow.at[i].row);
    });
    const inset = frameInset(style);
    return {
      order,
      rects,
      rows,
      frame: {
        left: at.x - inset.x,
        top: at.y - inset.y,
        right: at.x + flow.width + inset.x,
        bottom: at.y + flow.height + inset.y,
      },
    };
  };

  // Moves an image by (dx, dy), keeping where it was first for `moved`.
  const shift = (image: BoardItem, dx: number, dy: number) => {
    if (!dx && !dy) return;
    if (!moved.has(image)) moved.set(image, poseOf(image));
    image.x += dx;
    image.y += dy;
  };

  // Lays out every layout group again, innermost first, and remembers
  // where the images it moved were (see `takeMoves`). Forgets those of the
  // last one: a commit that changed nothing doesn't take them, and they
  // would slide the images from there on the next.
  const relayout = () => {
    moved = new Map();
    const blocks = blocksOf();
    for (const group of layoutGroups()) {
      const children = blocks.get(group.id);
      if (!children) continue;
      const order = orderOf(group.id).filter((id) => children.has(id));
      const boxes = new Map(
        order.map((id) => [id, boxOf(id, children.get(id)!)]),
      );
      const inner = new Map(
        order.map((id) => [id, blockBounds(children.get(id)!)]),
      );
      const before = placed.get(group.id);
      const at = anchorOf(group.id, order, children, boxes, inner, before);
      const sizes = new Map(
        [...boxes].map(([id, box]) => [
          id,
          { width: box.right - box.left, height: box.bottom - box.top },
        ]),
      );
      const { rects } = rowsOf(group.layout!, group.style, at, order, sizes);
      for (const id of order) {
        const box = boxes.get(id)!;
        const rect = rects.get(id)!;
        for (const image of children.get(id)!) {
          shift(image, rect.left - box.left, rect.top - box.top);
        }
      }
    }
  };

  // Top-left to lay the group's rows out from. Children whose images kept
  // their size tell where the group went: moved together, by the same
  // amount; otherwise it stayed. With none, as when every child scaled, the
  // box around them. Scaled alike, the images themselves too (rotating
  // them grows their boxes alike as well), the gaps and row width scale
  // with them, the row width then moved as little as keeps the children in
  // their rows: a group child's padding doesn't scale.
  const anchorOf = (
    id: string,
    order: string[],
    children: Map<string, BoardItem[]>,
    boxes: Map<string, Rect>,
    inner: Map<string, Rect>,
    before: Placed | undefined,
  ): Point => {
    const now = boundsOfRects(boxes.values());
    const corner = { x: now.left, y: now.top };
    if (!before) return corner;
    const moves: Point[] = [];
    const scales: { x: number; y: number; own: number }[] = [];
    for (const child of order) {
      const was = before.inner.get(child);
      if (!was) continue;
      const box = inner.get(child)!;
      const sx = width(box) / width(was);
      const sy = height(box) / height(was);
      if (same(sx, 1) && same(sy, 1)) {
        moves.push({ x: box.left - was.left, y: box.top - was.top });
      } else {
        // NaN, which matches no scale, when its images are all new.
        const image = children.get(child)!.find((i) => before.scales.has(i));
        const own = image ? scaleOf(image) / before.scales.get(image)! : NaN;
        scales.push({ x: sx, y: sy, own });
      }
    }
    if (moves.length) {
      const [d] = moves;
      const together = moves.every(
        (m) => near(m.x, d.x, width(now)) && near(m.y, d.y, height(now)),
      );
      return together
        ? { x: before.left + d.x, y: before.top + d.y }
        : { x: before.left, y: before.top };
    }
    const [k] = scales;
    if (
      k &&
      scales.every((s) => same(s.x, k.x) && same(s.y, k.x) && same(s.own, k.x))
    ) {
      const layout = groups.get(id)!.layout!;
      const wrapGap = layout.wrapGap * k.x;
      let rowWidth = layout.rowWidth * k.x;
      if (order.every((child) => before.boxes.has(child))) {
        const { at } = flowRows(
          order.map((child) => {
            const box = before.boxes.get(child)!;
            return { width: width(box), height: height(box) };
          }),
          layout.rowWidth,
          layout.gapX,
          layout.gapY,
          layout.wrapGap,
        );
        rowWidth = keepRows(
          order.map((child) => width(boxes.get(child)!)),
          at.map((cell) => cell.row),
          wrapGap,
          rowWidth,
        );
      }
      groups.get(id)!.layout = {
        gapX: layout.gapX * k.x,
        gapY: layout.gapY * k.x,
        rowWidth,
        wrapGap,
      };
    }
    return corner;
  };

  return {
    relayout,
    // Where the images `relayout` moved were before it, to slide them from;
    // forgets them.
    takeMoves: () => {
      const taken = moved;
      moved = new Map();
      return taken;
    },
    // Notes where every layout group is now, for the next `relayout`. Call
    // after every commit, undo, redo and sync, and before a commit of a
    // layout the caller placed itself (dragging a side of the frame moves
    // its top-left).
    remember: () => {
      const blocks = blocksOf();
      placed = new Map();
      for (const [id, children] of blocks) {
        const boxes = new Map(
          [...children].map(([child, list]) => [child, boxOf(child, list)]),
        );
        const inner = new Map(
          [...children].map(([child, list]) => [child, blockBounds(list)]),
        );
        const scales = new Map(
          [...children.values()].flat().map((image) => [image, scaleOf(image)]),
        );
        const { left, top } = boundsOfRects(boxes.values());
        placed.set(id, { left, top, boxes, inner, scales });
      }
    },
    // Where the rows of the layout group with `id` put its children, with
    // its own fields replaced by `layout`'s, from `at`, the top-left of the
    // rows inside its padding (by default where it was last laid out), and
    // in `order` (by default z-order). Null when a child isn't laid out
    // yet.
    rowsOf: (
      id: string,
      options: {
        layout?: Partial<GroupLayout>;
        at?: Point;
        order?: string[];
      } = {},
    ): RowLayout | null => {
      const group = groups.get(id);
      const before = placed.get(id);
      if (!group?.layout || !before) return null;
      const order = options.order ?? orderOf(id);
      if (!order.length || order.some((child) => !before.boxes.has(child))) {
        return null;
      }
      const sizes = new Map(
        order.map((child) => {
          const box = before.boxes.get(child)!;
          return [child, { width: width(box), height: height(box) }];
        }),
      );
      return rowsOf(
        { ...group.layout, ...options.layout },
        group.style,
        options.at ?? { x: before.left, y: before.top },
        order,
        sizes,
      );
    },
    // Each child's box as last laid out, by id.
    boxesOf: (id: string) => placed.get(id)?.boxes ?? new Map<string, Rect>(),
    // Images of each child of the layout group with `id`, by child id.
    childrenOf: (id: string) =>
      blocksOf().get(id) ?? new Map<string, BoardItem[]>(),
  };
}

export type Layouts = ReturnType<typeof createLayouts>;

const width = (r: Rect) => r.right - r.left;
const height = (r: Rect) => r.bottom - r.top;

// `rowWidth`, moved as little as it takes for boxes of `widths` to wrap
// into `rows` (see flowRows), or as is when no row width does.
function keepRows(
  widths: number[],
  rows: number[],
  wrapGap: number,
  rowWidth: number,
) {
  // At least the longest row, and under the shortest a row's next box
  // would make, by more than flowRows lets pass.
  let least = 0;
  let most = Infinity;
  let wrapX = 0;
  widths.forEach((w, i) => {
    if (i > 0 && rows[i] !== rows[i - 1]) {
      most = Math.min(most, wrapX + w);
      wrapX = 0;
    }
    least = Math.max(least, wrapX + w);
    wrapX += w + wrapGap;
  });
  most *= 1 - 1e-6;
  return least <= most ? Math.min(Math.max(rowWidth, least), most) : rowWidth;
}

function same(a: number, b: number) {
  return Math.abs(a - b) <= EPSILON * Math.max(Math.abs(a), Math.abs(b), 1);
}

// Within EPSILON of `size`, a length the two differ on.
function near(a: number, b: number, size: number) {
  return Math.abs(a - b) <= EPSILON * Math.max(size, 1);
}

// What tells how much an item was scaled: its scale, or for text, which
// keeps none, its frame's width.
function scaleOf(item: BoardItem) {
  return item instanceof BoardText ? item.width : Math.abs(item.sx);
}
