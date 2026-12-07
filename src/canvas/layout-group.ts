import type { Container, Graphics } from "pixi.js";

import { isTextField } from "@/lib/dom";
import { isMac } from "@/lib/platform";
import { matchesShortcut, SHORTCUTS } from "@/lib/shortcuts";

import { flowRows, gapOf } from "./arrange";
import type { AutoPan } from "./auto-pan";
import type { BoardImage } from "./board-image";
import { claim, isClaimed } from "./claim";
import type { Point, Rect } from "./geometry";
import {
  ancestorsOf,
  childrenOf,
  flatten,
  frameInset,
  type GroupLayout,
  type Groups,
} from "./groups";
import { poseOf, type createItemTween, type ItemMove } from "./item-tween";
import type { Layouts, RowLayout } from "./layout-groups";
import { hitTest } from "./selection";
import { GUIDE_COLOR } from "./snap";
import { EDGE_HIT, HANDLE_HIT } from "./transform";

// iris-300: the accent scale, lighter than the selection's iris-400, so the
// frame reads apart from it.
const FRAME_COLOR = 0xb1b0f2;
// Space between the children and the frame, in screen px.
const FRAME_PADDING = 8;
// Dashed frame border, in screen px.
const DASH = 4;
const DASH_GAP = 3;
// Insertion bar width, in screen px.
const INSERT_WIDTH = 2;
// From the pointer to the gap badge, right and up, in screen px.
const BADGE_OFFSET = 12;
// From the clicked point up to the gap input, in screen px, so it clears
// the pointer.
const GAP_INPUT_OFFSET = 12;
// Screen px a press must move before it counts as a drag.
const DRAG_THRESHOLD = 3;
// Faint frame that follows the pointer while resizing.
const GHOST_ALPHA = 0.4;
// Line at the center of a hovered gap, in screen px; shorter when the gap
// is.
const GAP_HANDLE_LENGTH = 20;
const GAP_HANDLE_WIDTH = 2;
// Around the line, in screen px.
const GAP_HANDLE_OUTLINE = 1;
// zinc-100.
const GAP_HANDLE_OUTLINE_COLOR = 0xf4f4f7;
// Tint of a hovered or dragged gap.
const GAP_ALPHA = 0.2;
// Diagonal lines across a hovered gap, in screen px apart.
const HATCH_SPACING = 6;
const HATCH_ALPHA = 0.5;
// The frame's sides don't grab the pointer this close to its corners, in
// screen px, which are transform's.
const CORNER_HIT = HANDLE_HIT + 2;

type ItemTween = ReturnType<typeof createItemTween>;
type Side = "left" | "right" | "top" | "bottom";
const OPPOSITE = {
  left: "right",
  right: "left",
  top: "bottom",
  bottom: "top",
} as const;

// Space between two children in a row (`axis` "x": dragged left and right)
// or between two rows ("y"), in world coordinates.
interface Gap {
  axis: "x" | "y";
  rect: Rect;
}

// The layout's field for the gaps along `axis`.
const gapKey = (axis: "x" | "y") => (axis === "x" ? "gapX" : "gapY");

// Ctrl (⌘ on macOS), which picks images past their groups, as selection's.
const isDeepKey = (e: { ctrlKey: boolean; metaKey: boolean }) =>
  isMac ? e.metaKey : e.ctrlKey;

// The board's items as clicks pick them, by id; see selection.ts.
export interface LayoutPicker {
  selectedItems: () => ReadonlySet<string>;
  // Group an item is directly in; null at the root.
  parentOf: (id: string) => string | null;
  // Item a click without keys on the image picks.
  itemAt: (image: BoardImage) => string;
  // Selected item the selected image is in.
  selectedItemOf: (image: BoardImage) => string;
  // Selects exactly these items.
  select: (ids: string[]) => void;
}

// Editing layout groups (see layout-groups.ts) on the board, while a layout
// group or children of one are selected:
// - - and = change both its gaps, between children in a row (`gapX`) and
//   between rows (`gapY`). Dragging the line at the center of a gap changes
//   the gaps along its axis; clicking a gap opens an input for them (gap
//   input mode).
// - Dragging a side of a selected layout group's frame changes its row
//   width.
// - ← → swap a selected child with the one before or after it, ↑ ↓ move it
//   to the row above or below; dragging a child moves it to the insertion
//   bar.
// Each change is an undo step. Registered after setupPanZoom and before
// crop, transform and selection, and before the canvas's keys: it takes
// the presses and keys it handles.
export function setupLayoutGroups(
  host: HTMLElement,
  world: Container,
  images: BoardImage[],
  groups: Groups,
  selected: Set<BoardImage>,
  overlay: Graphics,
  layouts: Layouts,
  itemTween: ItemTween,
  autoPan: AutoPan,
  picker: LayoutPicker,
  history: { commit(): boolean; amend(): boolean },
  // World point on an image still being added; see selection.ts.
  isCovered: (point: Point) => boolean,
  // Screen point on a transform handle of the selection, which wins over
  // gaps and children.
  isOverHandle: (point: Point) => boolean,
  // While cropping, everything here is off.
  isCropping: () => boolean,
  // Whether a pointer is pressed (a drag in progress).
  isPressed: () => boolean,
  // Whether Space is held to pan; pan-zoom then takes the pointer moves.
  isSpaceDown: () => boolean,
  // Fires when gap input mode opens, with the gap, its axis and the element
  // to put the input in, and with null when it closes.
  onGapInput: (
    input: { gap: number; axis: "x" | "y"; anchor: HTMLElement } | null,
  ) => void,
  signal: AbortSignal,
) {
  let drag:
    | {
        type: "move";
        // Layout group, and the child dragged.
        id: string;
        child: string;
        // Screen point of the press, for the drag threshold.
        from: Point;
        // World point of the press.
        start: Point;
        moved: boolean;
        // Where the group's images were at the press.
        origins: Map<BoardImage, Point>;
        // Order with the child at the insertion point, and its rows.
        order: string[];
        rows: RowLayout;
        // Child under the pointer and the side the bar is on; null until
        // the pointer is over another child.
        over: string | null;
        before: boolean;
      }
    | {
        type: "resize";
        id: string;
        origins: Map<BoardImage, Point>;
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
    | {
        type: "gap";
        id: string;
        origins: Map<BoardImage, Point>;
        // Index in gapsOf, which stays the same while the gap changes.
        index: number;
        axis: "x" | "y";
        // Screen point of the press, for the drag threshold; released
        // before it, the press opens gap input mode.
        from: Point;
        moved: boolean;
        // World point of the press.
        start: Point;
        // Gap at the press, and for the pointer.
        gap: number;
        to: number;
        rows: RowLayout | null;
      }
    | null = null;
  // Index in gapsOf of the gap under the pointer while nothing is pressed.
  let hoverGap: number | null = null;
  // Last pointer position over the board, in host coordinates.
  let pointer: Point | null = null;
  // Gap input mode: the layout group, the clicked world point, which the
  // input sits above, and the axis of the gaps it sets.
  let gapInput: { id: string; at: Point; axis: "x" | "y" } | null = null;
  // The layout group whose gap - or = changed in the last undo step, so the
  // next press folds into it.
  let gapRun: string | null = null;

  // The gap, by the pointer, while it is over a gap or drags one.
  const badge = document.createElement("div");
  badge.hidden = true;
  badge.className =
    "pointer-events-none fixed z-30 rounded-sm select-none bg-guide px-1 py-px font-mono text-[0.6875rem] font-medium whitespace-nowrap text-zinc-50 tabular-nums";
  host.append(badge);
  // Holds the gap input, which React renders into it. In the body, not
  // `host`, so the board's listeners don't take its presses and keys.
  const gapAnchor = document.createElement("div");
  gapAnchor.hidden = true;
  gapAnchor.className = "fixed z-30";
  document.body.append(gapAnchor);
  signal.addEventListener("abort", () => {
    badge.remove();
    gapAnchor.remove();
  });

  const toScreen = (p: Point) => ({
    x: world.x + p.x * world.scale.x,
    y: world.y + p.y * world.scale.y,
  });
  const toWorld = (p: Point) => ({
    x: (p.x - world.x) / world.scale.x,
    y: (p.y - world.y) / world.scale.y,
  });
  const pointerAt = (e: MouseEvent) => {
    const rect = host.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  // A world rect on screen, grown by `pad` screen px. Flipping the view
  // swaps its left and right.
  const screenRect = (r: Rect, pad = 0): Rect => {
    const a = toScreen({ x: r.left, y: r.top });
    const b = toScreen({ x: r.right, y: r.bottom });
    return {
      left: Math.min(a.x, b.x) - pad,
      top: Math.min(a.y, b.y) - pad,
      right: Math.max(a.x, b.x) + pad,
      bottom: Math.max(a.y, b.y) + pad,
    };
  };

  // The layout group the selection edits: `frame`, whose gaps can be
  // changed, is the one selected whole (`own`, its sides can be dragged),
  // or the one every selected item is directly in (`parent`); `child`, the
  // only selected item when it is in `parent`, can be moved in its rows.
  const target = () => {
    const units = [...picker.selectedItems()];
    const own =
      units.length === 1 && groups.get(units[0])?.layout ? units[0] : null;
    const parents = new Set(units.map(picker.parentOf));
    const [first] = parents;
    const parent =
      parents.size === 1 && first != null && groups.get(first)?.layout
        ? first
        : null;
    return {
      frame: own ?? parent,
      own: own !== null,
      parent,
      child: parent !== null && units.length === 1 ? units[0] : null,
    };
  };

  // Where each image of the layout group with `id` is now.
  const originsOf = (id: string) =>
    new Map(
      [...layouts.childrenOf(id).values()]
        .flat()
        .map((image) => [image, { x: image.x, y: image.y }]),
    );

  // Slides the children of the layout group with `id`, but `skip`, to where
  // `rows` puts them, from `origins`, where they were at the press. Not
  // `animate`: puts them there at once, to follow the pointer.
  const place = (
    id: string,
    origins: Map<BoardImage, Point>,
    rows: RowLayout,
    skip: string | null = null,
    animate = true,
  ) => {
    if (!animate) itemTween.finish();
    const boxes = layouts.boxesOf(id);
    const children = layouts.childrenOf(id);
    const moves: ItemMove[] = [];
    for (const [child, rect] of rows.rects) {
      if (child === skip) continue;
      const box = boxes.get(child)!;
      for (const image of children.get(child) ?? []) {
        const origin = origins.get(image)!;
        const to = {
          x: origin.x + rect.left - box.left,
          y: origin.y + rect.top - box.top,
          sx: image.sx,
          sy: image.sy,
        };
        if (to.x !== image.x || to.y !== image.y) {
          moves.push({ item: image, from: poseOf(image), to });
        }
      }
    }
    if (animate) itemTween.start(moves);
    else for (const { item, to } of moves) Object.assign(item, to);
  };

  // Puts the children of the layout group with `id` in `order`, topmost
  // first: their z-order is the order of the rows.
  const setOrder = (id: string, order: string[]) => {
    const children = childrenOf(images, groups);
    children.set(id, order.toReversed());
    const byId = new Map(images.map((image) => [image.id, image]));
    images.splice(
      0,
      images.length,
      ...flatten(children).map((child) => byId.get(child)!),
    );
    // Re-adding moves it to the top, so this rebuilds the z-order.
    for (const image of images) world.addChild(image.view);
  };

  // Centered above the clicked point; shown before React renders the input
  // into it, so the input can take focus.
  const placeGapAnchor = () => {
    gapAnchor.hidden = !gapInput;
    if (!gapInput) return;
    const rect = host.getBoundingClientRect();
    const p = toScreen(gapInput.at);
    gapAnchor.style.left = `${rect.left + p.x}px`;
    gapAnchor.style.top = `${rect.top + p.y - GAP_INPUT_OFFSET}px`;
    gapAnchor.style.transform = "translate(-50%, -100%)";
  };

  // Gap input mode for the layout group with `id`, opened by a click on a
  // gap along `axis` at the world point `at`.
  const openGapInput = (id: string, at: Point, axis: "x" | "y") => {
    gapInput = { id, at, axis };
    hoverGap = null;
    host.style.cursor = "";
    placeGapAnchor();
    onGapInput({
      gap: Math.round(groups.get(id)!.layout![gapKey(axis)]),
      axis,
      anchor: gapAnchor,
    });
  };
  // Closes gap input mode, setting its gaps to `gap` when given: one undo
  // step, and the rows stay, as with - and =.
  const closeGapInput = (gap?: number) => {
    if (!gapInput) return;
    const { id, axis } = gapInput;
    gapInput = null;
    placeGapAnchor();
    onGapInput(null);
    const layout = groups.get(id)?.layout;
    const key = gapKey(axis);
    if (layout && gap !== undefined && gap !== layout[key]) {
      groups.get(id)!.layout = { ...layout, [key]: gap };
      history.commit();
    }
  };

  // ← → swap the child with the one before or after it, as seen on screen;
  // ↑ ↓ move it into the place of the child in the row above or below whose
  // center is nearest. It stays put at either end.
  const stepChild = (
    id: string,
    child: string,
    direction: "left" | "right" | "up" | "down",
  ) => {
    const rows = layouts.rowsOf(id);
    if (!rows) return;
    const order = [...rows.order];
    const i = order.indexOf(child);
    if (direction === "left" || direction === "right") {
      // Flipped, the order runs right to left on screen.
      const step = (direction === "right" ? 1 : -1) * Math.sign(world.scale.x);
      const j = i + step;
      if (j < 0 || j >= order.length) return;
      [order[i], order[j]] = [order[j], order[i]];
    } else {
      const { rects } = rows;
      const row = rows.rows.get(child)! + (direction === "down" ? 1 : -1);
      const centerX = (r: Rect) => (r.left + r.right) / 2;
      const x = centerX(rects.get(child)!);
      let target: string | null = null;
      for (const other of order) {
        if (rows.rows.get(other) !== row) continue;
        const distance = Math.abs(centerX(rects.get(other)!) - x);
        if (!target || distance < Math.abs(centerX(rects.get(target)!) - x)) {
          target = other;
        }
      }
      if (!target) return;
      const k = order.indexOf(target);
      order.splice(i, 1);
      order.splice(k, 0, child);
    }
    setOrder(id, order);
    history.commit();
  };

  // One step of both gaps, by tidy up's (Ctrl/⌘ P) gap for the children.
  // A held key, or presses one after another, is one undo step.
  const changeGap = (id: string, more: boolean) => {
    const layout = groups.get(id)!.layout!;
    const boxes = [...layouts.boxesOf(id).values()];
    if (!boxes.length) return;
    const step = gapOf(boxes.map((box) => box.bottom - box.top));
    const stepped = (gap: number) => Math.max(gap + (more ? step : -step), 0);
    const gapX = stepped(layout.gapX);
    const gapY = stepped(layout.gapY);
    if (gapX === layout.gapX && gapY === layout.gapY) return;
    groups.get(id)!.layout = { ...layout, gapX, gapY };
    if (gapRun === id) {
      if (!history.amend()) return;
    } else if (!history.commit()) return;
    gapRun = id;
  };

  // Side of the frame of the layout group with `id` under the screen point,
  // by the world side it moves. Not near the corners.
  const sideAt = (id: string, point: Point): Side | null => {
    const rows = layouts.rowsOf(id);
    if (!rows) return null;
    const r = screenRect(rows.frame);
    const near = (a: number, b: number) => Math.abs(a - b) <= EDGE_HIT;
    const alongX =
      point.x >= r.left + CORNER_HIT && point.x <= r.right - CORNER_HIT;
    const alongY =
      point.y >= r.top + CORNER_HIT && point.y <= r.bottom - CORNER_HIT;
    const flipped = world.scale.x < 0;
    if (alongY && near(point.x, r.left)) return flipped ? "right" : "left";
    if (alongY && near(point.x, r.right)) return flipped ? "left" : "right";
    if (alongX && near(point.y, r.top)) return "top";
    if (alongX && near(point.y, r.bottom)) return "bottom";
    return null;
  };
  const cursorOf = (side: Side) =>
    side === "left" || side === "right" ? "ew-resize" : "ns-resize";
  // Gap of `rows` under the screen point, as an index in gapsOf. Gaps
  // narrower than the edges' grab distance grab as if that wide, so a zero
  // gap can be dragged open.
  const gapAt = (rows: RowLayout, point: Point) => {
    const index = gapsOf(rows).findIndex(({ axis, rect }) => {
      const r = screenRect(rect);
      const [lo, hi] =
        axis === "x"
          ? (["left", "right"] as const)
          : (["top", "bottom"] as const);
      const grow = Math.max(EDGE_HIT - (r[hi] - r[lo]) / 2, 0);
      r[lo] -= grow;
      r[hi] += grow;
      return (
        point.x >= r.left &&
        point.x <= r.right &&
        point.y >= r.top &&
        point.y <= r.bottom
      );
    });
    return index < 0 ? null : index;
  };

  host.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || isClaimed(e) || isCropping()) return;
      // A press on the board only closes gap input mode: the input's blur
      // applies the gap.
      if (gapInput) {
        claim(e);
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        // Blurred elsewhere already, without closing it.
        closeGapInput();
        return;
      }
      const point = pointerAt(e);
      if (isOverHandle(point)) return;
      const { frame, own } = target();
      const rows = frame === null ? null : layouts.rowsOf(frame);
      if (frame !== null && rows) {
        const side = own ? sideAt(frame, point) : null;
        if (side) {
          claim(e);
          host.setPointerCapture(e.pointerId);
          itemTween.finish();
          const p = toWorld(point);
          drag = {
            type: "resize",
            id: frame,
            origins: originsOf(frame),
            side,
            offset:
              rows.frame[side] -
              (side === "left" || side === "right" ? p.x : p.y),
            from: rows.frame,
            layout: null,
            rows: null,
            to: rows.frame[side],
            heights: [],
          };
          if (side === "top" || side === "bottom") {
            const { gapX, gapY } = groups.get(frame)!.layout!;
            const sizes = rows.order.map((child) => {
              const r = rows.rects.get(child)!;
              return { width: r.right - r.left, height: r.bottom - r.top };
            });
            let rowWidth = Math.max(...sizes.map((size) => size.width));
            // Each pass pulls at least one child up a row, until all are on
            // one.
            for (;;) {
              const flow = flowRows(sizes, rowWidth, gapX, gapY, gapX);
              drag.heights.push({ rowWidth, height: flow.height });
              if (flow.next === Infinity) break;
              rowWidth = flow.next;
            }
          }
          return;
        }
        const gap = gapAt(rows, point);
        if (gap !== null) {
          claim(e);
          host.setPointerCapture(e.pointerId);
          itemTween.finish();
          const { axis } = gapsOf(rows)[gap];
          const value = groups.get(frame)!.layout![gapKey(axis)];
          drag = {
            type: "gap",
            id: frame,
            origins: originsOf(frame),
            index: gap,
            axis,
            from: point,
            moved: false,
            start: toWorld(point),
            gap: value,
            to: value,
            rows: null,
          };
          return;
        }
      }
      // A child of a layout group, about to be the only item selected, is
      // dragged to a new place in its rows, not moved freely. Shift, Alt and
      // Ctrl (⌘) presses are selection's.
      if (e.shiftKey || e.altKey || isDeepKey(e)) return;
      const start = toWorld(point);
      const hit = isCovered(start) ? null : hitTest(images, start);
      if (!hit) return;
      let child: string;
      if (selected.has(hit)) {
        if (picker.selectedItems().size !== 1) return;
        child = picker.selectedItemOf(hit);
      } else child = picker.itemAt(hit);
      const id = picker.parentOf(child);
      if (id === null || !groups.get(id)?.layout) return;
      const childRows = layouts.rowsOf(id);
      if (!childRows) return;
      claim(e);
      host.setPointerCapture(e.pointerId);
      if (!selected.has(hit)) picker.select([child]);
      itemTween.finish();
      drag = {
        type: "move",
        id,
        child,
        from: point,
        start,
        moved: false,
        origins: originsOf(id),
        order: childRows.order,
        rows: childRows,
        over: null,
        before: false,
      };
    },
    { signal },
  );

  // In the capture phase, so it keeps up while pan-zoom takes the moves.
  host.addEventListener("pointermove", (e) => (pointer = pointerAt(e)), {
    capture: true,
    signal,
  });
  // Finds the gap under the pointer, or the frame's side, which wins over
  // gaps; returns the cursor for it, or null over neither.
  const updateHover = () => {
    hoverGap = null;
    // Gaps show no hover in gap input mode, nor during another drag, nor
    // under a handle.
    if (!pointer || gapInput || isPressed() || isOverHandle(pointer)) {
      return null;
    }
    const { frame, own } = target();
    const rows = frame === null ? null : layouts.rowsOf(frame);
    if (frame === null || !rows) return null;
    const side = own ? sideAt(frame, pointer) : null;
    if (side) return cursorOf(side);
    hoverGap = gapAt(rows, pointer);
    if (hoverGap === null) return null;
    return gapsOf(rows)[hoverGap].axis === "x" ? "ew-resize" : "ns-resize";
  };

  host.addEventListener(
    "pointermove",
    (e) => {
      if (isCropping()) return;
      const point = pointer!;
      if (drag) {
        // Keeps transform's handle cursors and selection's hover out.
        e.stopImmediatePropagation();
        if (drag.type === "resize") {
          resize(toWorld(point));
          // The same screen point lies elsewhere on the board once panned.
          autoPan.follow(point, () => resize(toWorld(point)));
        } else if (drag.type === "gap") dragGap(point);
        else dragChild(point);
        return;
      }
      const cursor = updateHover();
      if (!cursor) return;
      host.style.cursor = cursor;
      // Keeps transform's handle cursor and selection's hover out.
      e.stopImmediatePropagation();
    },
    { signal },
  );
  // Back from panning with Space: the pointer may be over a gap again,
  // without moving. After setupPanZoom's keyup has released Space and reset
  // the cursor.
  window.addEventListener(
    "keyup",
    (e) => {
      if (e.code !== "Space" || isCropping() || drag) return;
      const cursor = updateHover();
      if (cursor) host.style.cursor = cursor;
    },
    { signal },
  );

  const dragChild = (point: Point) => {
    if (drag?.type !== "move") return;
    if (!drag.moved) {
      const distance = Math.hypot(point.x - drag.from.x, point.y - drag.from.y);
      if (distance < DRAG_THRESHOLD) return;
      drag.moved = true;
    }
    const p = toWorld(point);
    const { id, child, rows } = drag;
    const rest = layouts.rowsOf(id)!.order.filter((other) => other !== child);
    // Hit test where the children are headed, not where they are mid-slide.
    // Over the gap the child leaves, the insertion point stays.
    const over = rest.find((other) => {
      const r = rows.rects.get(other)!;
      return p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
    });
    if (over) {
      const r = rows.rects.get(over)!;
      const before = p.x < (r.left + r.right) / 2;
      const index = rest.indexOf(over) + (before ? 0 : 1);
      drag.over = over;
      drag.before = before;
      if (drag.order.indexOf(child) !== index) {
        rest.splice(index, 0, child);
        drag.order = rest;
        drag.rows = layouts.rowsOf(id, { order: rest })!;
        // The others make room; the child stays under the pointer.
        place(id, drag.origins, drag.rows, child);
      }
    }
    // Follows the pointer, kept inside the frame.
    const box = layouts.boxesOf(id).get(child)!;
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    const frame = drag.rows.frame;
    const left = clamp(
      box.left + p.x - drag.start.x,
      frame.left,
      frame.right - width,
    );
    const top = clamp(
      box.top + p.y - drag.start.y,
      frame.top,
      frame.bottom - height,
    );
    for (const image of layouts.childrenOf(id).get(child)!) {
      const origin = drag.origins.get(image)!;
      image.x = origin.x + left - box.left;
      image.y = origin.y + top - box.top;
    }
  };

  const resize = (p: Point) => {
    if (drag?.type !== "resize") return;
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
      resize(p);
      return;
    }
    drag.layout = layout;
    drag.rows = next;
    place(id, drag.origins, next);
  };

  // Changes the gaps along the dragged gap's axis by how far the pointer
  // moved along it, from 0 up, in whole board px. Rows wrap as before, so
  // they stay.
  const dragGap = (point: Point) => {
    if (drag?.type !== "gap") return;
    if (!drag.moved) {
      const distance = Math.hypot(point.x - drag.from.x, point.y - drag.from.y);
      if (distance < DRAG_THRESHOLD) return;
      drag.moved = true;
    }
    const p = toWorld(point);
    const { axis } = drag;
    const gap = Math.max(Math.round(drag.gap + p[axis] - drag.start[axis]), 0);
    drag.to = gap;
    drag.rows = layouts.rowsOf(drag.id, { layout: { [gapKey(axis)]: gap } })!;
    place(drag.id, drag.origins, drag.rows, null, false);
  };

  const endDrag = () => {
    autoPan.stop();
    if (!drag) return;
    const ended = drag;
    drag = null;
    host.style.cursor = "";
    const { id } = ended;
    if (ended.type === "move") {
      if (!ended.moved) return;
      const block = layouts.childrenOf(id).get(ended.child)!;
      // Slides from under the pointer to its place.
      const from = block.map(poseOf);
      const current = layouts.rowsOf(id)!;
      const same = ended.order.every((child, i) => child === current.order[i]);
      const rows = same ? current : ended.rows;
      place(id, ended.origins, rows, null, false);
      if (!same) {
        setOrder(id, ended.order);
        history.commit();
      }
      itemTween.start(
        block.map((image, i) => ({
          item: image,
          from: from[i],
          to: poseOf(image),
        })),
      );
      return;
    }
    if (ended.type === "gap" && !ended.moved) {
      openGapInput(id, ended.start, ended.axis);
      return;
    }
    if (!ended.rows) return;
    const layout = groups.get(id)!.layout!;
    if (ended.type === "gap") {
      const key = gapKey(ended.axis);
      if (ended.to === layout[key]) return;
      groups.get(id)!.layout = { ...layout, [key]: ended.to };
    } else {
      if (!ended.layout) return;
      groups.get(id)!.layout = ended.layout;
    }
    // Lands the children where the pointer left them, and keeps the group
    // there: a side dragged from the left or top moves its top-left, unless
    // in a layout group (see resize).
    place(id, ended.origins, ended.rows, null, false);
    layouts.remember();
    history.commit();
  };
  host.addEventListener("pointerup", endDrag, { signal });
  host.addEventListener("pointercancel", endDrag, { signal });
  host.addEventListener("pointerleave", () => (hoverGap = null), { signal });

  // Registered before crop's, selection's and the canvas's own keys, so it
  // can take the arrow keys from the nudge.
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.defaultPrevented || isTextField(e.target) || isCropping()) return;
      const direction = matchesShortcut(e, SHORTCUTS.layoutMoveLeft)
        ? "left"
        : matchesShortcut(e, SHORTCUTS.layoutMoveRight)
          ? "right"
          : matchesShortcut(e, SHORTCUTS.layoutMoveUp)
            ? "up"
            : matchesShortcut(e, SHORTCUTS.layoutMoveDown)
              ? "down"
              : null;
      const less = matchesShortcut(e, SHORTCUTS.layoutGapDown);
      const more = matchesShortcut(e, SHORTCUTS.layoutGapUp);
      if (!direction && !less && !more) return;
      const { frame, parent, child } = target();
      if (direction) {
        if (parent === null || child === null) return;
        e.preventDefault();
        // A drag in progress would commit over it, like undo.
        if (!drag && !isPressed()) stepChild(parent, child, direction);
        return;
      }
      if (frame === null) return;
      e.preventDefault();
      if (!drag && !isPressed()) changeGap(frame, more);
    },
    { signal },
  );

  const dashedRect = (r: Rect) => {
    const corners = [
      { x: r.left, y: r.top },
      { x: r.right, y: r.top },
      { x: r.right, y: r.bottom },
      { x: r.left, y: r.bottom },
    ];
    // Dashes restart at each corner.
    for (let i = 0; i < 4; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 4];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      for (let t = 0; t < length; t += DASH + DASH_GAP) {
        const u = t / length;
        const v = Math.min(t + DASH, length) / length;
        overlay
          .moveTo(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u)
          .lineTo(a.x + (b.x - a.x) * v, a.y + (b.y - a.y) * v);
      }
    }
    overlay.stroke({ width: 1, color: FRAME_COLOR });
  };

  // Draws the frame, gaps and insertion bar into `overlay`, over the
  // selection's and transform's; call it every frame.
  const draw = () => {
    // Holding Space hides the hover, which the keyup finds again.
    const hover = isSpaceDown() ? null : hoverGap;
    const t = target();
    const id = drag?.id ?? gapInput?.id ?? t.frame;
    const rows =
      id === null
        ? null
        : drag?.type === "move"
          ? drag.rows
          : (drag?.rows ?? layouts.rowsOf(id));
    badge.hidden = true;
    placeGapAnchor();
    if (id === null || !rows || isCropping()) return;

    // Children selected: the frame shows the group they are laid out in. A
    // layout group selected whole has transform's frame.
    if (drag?.type === "move" || (!t.own && t.parent === id)) {
      dashedRect(screenRect(rows.frame, FRAME_PADDING));
    }

    if (drag?.type === "move" && drag.moved && drag.over) {
      const r = rows.rects.get(drag.over)!;
      const gap = groups.get(id)!.layout!.gapX / 2;
      const x = drag.before ? r.left - gap : r.right + gap;
      const top = toScreen({ x, y: r.top });
      const bottom = toScreen({ x, y: r.bottom });
      overlay
        .rect(top.x - INSERT_WIDTH / 2, top.y, INSERT_WIDTH, bottom.y - top.y)
        .fill(FRAME_COLOR);
    }

    // A press on a gap looks like hovering it until it turns into a drag.
    // Axis of the gaps being dragged, once the press is a drag.
    const dragAxis = drag?.type === "gap" && drag.moved ? drag.axis : null;
    const gapIndex = gapInput
      ? null
      : drag?.type === "gap"
        ? drag.index
        : drag
          ? null
          : hover;
    const gaps = gapInput || gapIndex !== null ? gapsOf(rows) : [];
    // While the gaps along an axis change, all of them show, as they all
    // change; the center line and hatching only on the one hovered. In gap
    // input mode, the gaps it sets show as an outline only.
    gaps.forEach((gap, i) => {
      const r = screenRect(gap.rect);
      if (gapInput) {
        if (gap.axis !== gapInput.axis) return;
        overlay
          .rect(r.left, r.top, r.right - r.left, r.bottom - r.top)
          .stroke({ width: 1, color: GUIDE_COLOR });
        return;
      }
      if (i !== gapIndex && gap.axis !== dragAxis) return;
      overlay
        .rect(r.left, r.top, r.right - r.left, r.bottom - r.top)
        .fill({ color: GUIDE_COLOR, alpha: GAP_ALPHA });
      if (i !== gapIndex || dragAxis) return;
      const cx = (r.left + r.right) / 2;
      const cy = (r.top + r.bottom) / 2;
      // Along the gap: across the children's sides it lies between.
      const length = Math.min(
        GAP_HANDLE_LENGTH,
        gap.axis === "x" ? r.bottom - r.top : r.right - r.left,
      );
      const [w, h] =
        gap.axis === "x"
          ? [GAP_HANDLE_WIDTH, length]
          : [length, GAP_HANDLE_WIDTH];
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
    });

    if (drag?.type === "resize" && drag.rows) {
      const ghost = screenRect({ ...drag.from, [drag.side]: drag.to });
      overlay
        .rect(
          ghost.left,
          ghost.top,
          ghost.right - ghost.left,
          ghost.bottom - ghost.top,
        )
        .stroke({ width: 1, color: FRAME_COLOR, alpha: GHOST_ALPHA });
    }

    // The hovered gap's axis; the rows may have changed under it.
    const hoverAxis =
      !drag && hover !== null ? gapsOf(rows)[hover]?.axis : null;
    const gap =
      drag?.type === "gap"
        ? drag.to
        : hoverAxis
          ? groups.get(id)!.layout![gapKey(hoverAxis)]
          : null;
    badge.hidden = gap === null || !pointer;
    if (gap !== null && pointer) {
      const rect = host.getBoundingClientRect();
      badge.textContent = String(Math.round(gap));
      badge.style.left = `${rect.left + pointer.x + BADGE_OFFSET}px`;
      badge.style.top = `${rect.top + pointer.y - BADGE_OFFSET}px`;
      badge.style.transform = "translateY(-100%)";
    }
  };

  return {
    closeGapInput,
    // Ends a run of - or = presses: the next starts a new undo step. Call
    // after every commit, undo and redo.
    endRun: () => (gapRun = null),
    // Images of the child being dragged in its rows, drawn over the rest.
    lifted: () =>
      drag?.type === "move" && drag.moved
        ? (layouts.childrenOf(drag.id).get(drag.child) ?? [])
        : [],
    draw,
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

// Gaps between neighbors in each row, then between each two rows across the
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
