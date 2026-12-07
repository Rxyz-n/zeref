import type { Container, Graphics } from "pixi.js";

import type { BoardImage } from "./board-image";
import { boundsOf, intersects, type Point, type Rect } from "./geometry";
import { ancestorsOf, groupFrames, type Groups } from "./groups";
import { zoomOf } from "./viewport";

// Alignment guides, apart from the selection's iris. Same as the `guide`
// color token in src/styles/index.css.
export const GUIDE_COLOR = 0xff5ca8;
// A side or center snaps to another item's within this distance, in screen
// px.
const SNAP_DISTANCE = 6;
// Lines closer than this count as lined up, in board px: snapped positions
// carry float error.
const ALIGNED = 1e-3;

export type Axis = "x" | "y";

// Line `axis` = `at`, from `from` to `to` along the other axis, in world
// coordinates.
export interface Guide {
  axis: Axis;
  at: number;
  from: number;
  to: number;
}

// Boxes on screen a drag snaps to: the unselected items, a group by its
// frame (see groupFrames), not by what is in it. A group holding a selected
// image moves or changes with the drag: it isn't snapped to, but the items
// in it are.
export function snapTargets(
  images: BoardImage[],
  groups: Groups,
  selected: Set<BoardImage>,
  world: Container,
  screen: { width: number; height: number },
): Rect[] {
  const toWorld = (p: Point) => ({
    x: (p.x - world.x) / world.scale.x,
    y: (p.y - world.y) / world.scale.y,
  });
  const area = boundsOf([
    toWorld({ x: 0, y: 0 }),
    toWorld({ x: screen.width, y: screen.height }),
  ]);
  const holding = new Set(
    [...selected].flatMap((image) => ancestorsOf(image.parentId, groups)),
  );
  // Whether the items in `parentId` are snapped to: at the root, or in a
  // group holding a selected image (and so are the groups it is in).
  const open = (parentId: string | null) =>
    parentId === null || holding.has(parentId);
  const frames = [...groupFrames(images, groups)]
    .filter(([id]) => !holding.has(id) && open(groups.get(id)!.parentId))
    .map(([, frame]) => frame);
  return [
    ...images
      .filter((image) => !selected.has(image) && open(image.parentId))
      .map((image) => boundsOf(image.corners())),
    ...frames,
  ].filter((box) => intersects(box, area));
}

// Snap distance in board px at the current zoom.
export function snapThreshold(world: Container) {
  return SNAP_DISTANCE / zoomOf(world);
}

// Closest side or center of a target to `value` along `axis`, within
// `threshold`; null when there is none.
export function nearestLine(
  value: number,
  axis: Axis,
  targets: Rect[],
  threshold: number,
): number | null {
  let best: number | null = null;
  for (const target of targets) {
    for (const line of linesOf(target, axis)) {
      const distance = Math.abs(line - value);
      if (
        distance <= threshold &&
        (best === null || distance < Math.abs(best - value))
      ) {
        best = line;
      }
    }
  }
  return best;
}

// Shift that puts whichever of the box's left, center or right (and top,
// middle or bottom) is closest to a target's side or center onto it; 0 on
// an axis with none within `threshold`.
export function snapBoxToItems(
  box: Rect,
  targets: Rect[],
  threshold: number,
): Point {
  const shift = (axis: Axis) => {
    let best: number | null = null;
    for (const value of linesOf(box, axis)) {
      const line = nearestLine(value, axis, targets, threshold);
      if (line === null) continue;
      if (best === null || Math.abs(line - value) < Math.abs(best)) {
        best = line - value;
      }
    }
    return best ?? 0;
  };
  return { x: shift("x"), y: shift("y") };
}

// One guide per side or center of `box` lined up with a target's, spanning
// the box and every target on that line.
export function alignmentGuides(box: Rect, targets: Rect[]): Guide[] {
  const guides: Guide[] = [];
  for (const axis of ["x", "y"] as const) {
    const across = (b: Rect) =>
      axis === "x" ? [b.top, b.bottom] : [b.left, b.right];
    for (const at of linesOf(box, axis)) {
      let [from, to] = across(box);
      let aligned = false;
      for (const target of targets) {
        if (!linesOf(target, axis).some((l) => Math.abs(l - at) < ALIGNED)) {
          continue;
        }
        aligned = true;
        const [start, end] = across(target);
        from = Math.min(from, start);
        to = Math.max(to, end);
      }
      if (aligned) guides.push({ axis, at, from, to });
    }
  }
  return guides;
}

// Draws `guides` into `overlay`, in screen space.
export function drawGuides(
  overlay: Graphics,
  guides: Guide[],
  world: Container,
) {
  if (!guides.length) return;
  const toScreen = (p: Point) => ({
    x: world.x + p.x * world.scale.x,
    y: world.y + p.y * world.scale.y,
  });
  for (const { axis, at, from, to } of guides) {
    const a = toScreen(axis === "x" ? { x: at, y: from } : { x: from, y: at });
    const b = toScreen(axis === "x" ? { x: at, y: to } : { x: to, y: at });
    overlay.moveTo(a.x, a.y).lineTo(b.x, b.y);
  }
  overlay.stroke({ width: 1, color: GUIDE_COLOR });
}

// Sides and center of `box` along `axis`.
function linesOf(box: Rect, axis: Axis) {
  return axis === "x"
    ? [box.left, (box.left + box.right) / 2, box.right]
    : [box.top, (box.top + box.bottom) / 2, box.bottom];
}
