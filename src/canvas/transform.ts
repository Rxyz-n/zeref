import type { Container, Graphics } from "pixi.js";

import i18n from "@/lib/i18n";

import type { AutoPan } from "./auto-pan";
import type { BoardItem, Radii } from "./board-item";
import { BoardText, type TextResize } from "./board-text";
import { claim, isClaimed } from "./claim";
import { boundsOf, rectCorners, type Point, type Rect } from "./geometry";
import { snapToGrid, type GridSnap } from "./grid";
import type { Groups } from "./groups";
import { SELECTION_COLOR } from "./selection";
import {
  alignmentGuides,
  drawGuides,
  nearestLine,
  snapTargets,
  snapThreshold,
  type Axis,
  type Guide,
} from "./snap";
import { zoomOf } from "./viewport";

// Corner handle square side, in screen px.
const HANDLE_SIZE = 7;
// Corner handles grab the pointer within this distance, in screen px.
export const HANDLE_HIT = 6;
// Rotate zones: invisible circles just outside each corner, in screen px.
export const ROTATE_OFFSET = 13;
export const ROTATE_RADIUS = 16;
// Edges grab the pointer within this distance, in screen px.
export const EDGE_HIT = 4;
// Edges can't be dragged when a side is shorter than this on screen, so
// small images stay easy to select and move.
const MIN_SIDE_FOR_EDGES = 44;
// Text alone keeps its sides down to this, in screen px: a line of text is
// shorter than the above, and its sides are how it wraps.
const MIN_SIDE_FOR_TEXT_EDGES = 12;
// Smallest frame side one drag can leave, in board px. Past it the frame
// flips instead of vanishing.
const MIN_SIDE = 1;
// Gap between the frame and the size label, in screen px.
const LABEL_GAP = 8;
// Shift + rotate snaps to this step.
export const ROTATE_STEP = Math.PI / 12;
// Radius handle circle radius, in screen px.
const RADIUS_HANDLE_SIZE = 4;
// Radius handles sit at least this far in from their corner, along both
// sides, in screen px.
const RADIUS_HANDLE_INSET = 12;
// Radius handles show only when both sides are this long on screen.
const MIN_SIDE_FOR_RADIUS = 64;

interface Handle {
  type: "corner" | "edge" | "rotate" | "radius";
  // Corner i of the frame, or the edge from corner i to corner i + 1.
  index: number;
  // Screen point; for an edge, its start.
  at: Point;
  // Edge only: its end, in screen coords. The whole side is grabbable.
  to?: Point;
  cursor: string;
}

interface Origin {
  x: number;
  y: number;
  sx: number;
  sy: number;
  rotation: number;
  // Text only: scaling changes its frame and how it sizes (see
  // BoardText.settle), from these each time.
  frame: { width: number; height: number };
  resize?: TextResize;
}

// Figma-style transform frame around the selection. One image: its own
// rotated frame. Several, or a group (even of one): one axis-aligned frame
// around them all. A label along the frame's lowest side, turned with it,
// shows the size, or the angle while rotating.
// - Corner: resize freely. Shift: keep the ratio.
// - Side (no visible handle): resize one axis. Shift: keep the ratio.
// - Alt, with either: around the center.
// - Grid snap on: the moving sides of the frame's axis-aligned box land on
//   the grid (hard snap). Off: they snap to the sides and centers of the
//   items on screen, a group by its frame (see snapTargets), when close
//   (soft snap, always on). Guides show the boxes it lines up with.
// - Near or past the host's edge, the view pans while resizing.
// - Dragging past the opposite side flips the selection.
// - Just outside a corner: rotate around the center. Shift: 15° steps.
// - Circle inside a corner (one image): round all corners. Alt: only that
//   one.
// - A selection with a layout group in it, selected whole: corners scale it
//   keeping the ratio, it has no side handles (a layout group alone: its
//   sides are layout-group.ts's), and it doesn't rotate. Rotating or
//   stretching would break the layout group's rows.
// - A group's padding and border stay as it scales: the images scale by
//   the box around them, which the frame's sides stay that far out from.
// Returns `draw`, which draws the frame into `overlay` (call it every
// frame), and `hide`, which hides the label while something else is drawn.
// `commit` records each drag as an undo step.
// TODO: format the label numbers with i18next once it is set up.
export function setupTransform(
  host: HTMLElement,
  world: Container,
  images: BoardItem[],
  groups: Groups,
  // Shared with setupSelection, which changes it.
  selected: Set<BoardItem>,
  overlay: Graphics,
  commit: () => void,
  autoPan: AutoPan,
  gridSnap: GridSnap,
  // Whether the selection is one leaf of the layers tree (an image, GIF or
  // video; later text or a drawing), not a group, even of one.
  isSingleLeaf: () => boolean,
  // Box around the selected items: a group's frame grows by its padding
  // and border.
  selectionFrame: () => Rect,
  // Whether the selection has a layout group in it, selected whole.
  hasLayoutGroup: () => boolean,
  signal: AbortSignal,
) {
  let drag:
    | {
        type: "corner" | "edge";
        origins: Map<BoardItem, Origin>;
        // World points: the dragged handle, the one across from it, and the
        // frame center, on the box around the images, inside the padding.
        handle: Point;
        opposite: Point;
        center: Point;
        // That box's corners at the press, clockwise from top-left.
        frame: Point[];
        // From the dragged handle to the frame's, past the padding.
        shift: Point;
        // How far the frame's sides are out from that box.
        margins: Rect;
        // Angle of the frame's axes: the image's for one, 0 for several or a
        // group.
        rotation: number;
        // Edge only: the frame axis being resized.
        axis: "x" | "y";
        single: boolean;
        // Boxes of the images on screen it snaps to.
        targets: Rect[];
        guides: Guide[];
      }
    | {
        type: "rotate";
        origins: Map<BoardItem, Origin>;
        center: Point;
        // Pointer angle around the center at the press.
        startAngle: number;
        // How far the drag has turned the selection so far.
        turned: number;
        single: boolean;
      }
    | {
        type: "radius";
        image: BoardItem;
        // Frame corner being dragged.
        index: number;
        // Radii as drawn at the press.
        radii: Radii;
        // World point of the corner, and unit vectors from it along its two
        // sides.
        corner: Point;
        along: [Point, Point];
        // Pointer's inset from the corner at the press, in board px.
        start: number;
      }
    | null = null;

  const toScreen = (p: Point) => ({
    x: world.x + p.x * world.scale.x,
    y: world.y + p.y * world.scale.y,
  });
  const toWorld = (p: Point) => ({
    x: (p.x - world.x) / world.scale.x,
    y: (p.y - world.y) / world.scale.y,
  });
  // Size label; positioned in `draw`.
  const label = document.createElement("div");
  label.hidden = true;
  label.className =
    "pointer-events-none fixed z-30 rounded-sm bg-iris-400 px-1 py-px text-[0.6875rem] font-medium whitespace-nowrap text-white tabular-nums";
  host.append(label);
  signal.addEventListener("abort", () => label.remove());

  const pointerAt = (e: PointerEvent) => {
    const rect = host.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  // Frame corners in world coordinates, clockwise from top-left.
  const getFrame = () =>
    isSingleLeaf() ? [...selected][0].corners() : rectCorners(selectionFrame());

  const getHandles = (): Handle[] => {
    if (selected.size === 0) return [];
    const corners = getFrame().map(toScreen);
    const center = midpoint(corners[0], corners[2]);
    const angle = (p: Point) =>
      (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI;
    const handles: Handle[] = [];
    const layout = hasLayoutGroup();

    if (!layout) {
      corners.forEach((p, index) => {
        const length = Math.hypot(p.x - center.x, p.y - center.y) || 1;
        handles.push({
          type: "rotate",
          index,
          at: {
            x: p.x + ((p.x - center.x) / length) * ROTATE_OFFSET,
            y: p.y + ((p.y - center.y) / length) * ROTATE_OFFSET,
          },
          cursor: rotateCursor(angle(p) + 135),
        });
      });
    }

    const side = (i: number) => {
      const next = corners[(i + 1) % 4];
      return Math.hypot(next.x - corners[i].x, next.y - corners[i].y);
    };
    const minSide =
      isSingleLeaf() && [...selected][0] instanceof BoardText
        ? MIN_SIDE_FOR_TEXT_EDGES
        : MIN_SIDE_FOR_EDGES;
    if (!layout && side(0) > minSide && side(1) > minSide) {
      corners.forEach((at, index) => {
        const to = corners[(index + 1) % 4];
        handles.push({
          type: "edge",
          index,
          at,
          to,
          cursor: resizeCursor(angle(midpoint(at, to))),
        });
      });
    }

    corners.forEach((at, index) => {
      handles.push({
        type: "corner",
        index,
        at,
        cursor: resizeCursor(angle(at)),
      });
    });

    // Last, so they win over the rest: they never overlap other handles.
    // Text rounds only its background.
    const [image] = selected;
    if (
      isSingleLeaf() &&
      (!(image instanceof BoardText) || image.background !== null) &&
      side(0) >= MIN_SIDE_FOR_RADIUS &&
      side(1) >= MIN_SIDE_FOR_RADIUS
    ) {
      const radii = image.cornerRadii();
      corners.forEach((corner, index) => {
        const [a, b] = sideDirections(corners, index);
        // At the center of the corner's arc, kept off the corner when the
        // radius is small and short of the frame's middle.
        const inset = Math.min(
          Math.max(radii[index] * zoomOf(world), RADIUS_HANDLE_INSET),
          Math.min(side(0), side(1)) / 2,
        );
        handles.push({
          type: "radius",
          index,
          at: {
            x: corner.x + (a.x + b.x) * inset,
            y: corner.y + (a.y + b.y) * inset,
          },
          cursor: "default",
        });
      });
    }
    return handles;
  };

  // Topmost handle under the screen point. Corners and edges draw over the
  // rotate zones, so they are checked first.
  const handleAt = (point: Point) => {
    const handles = getHandles().reverse();
    return (
      handles.find((h) => {
        if (h.to) return distanceToSegment(point, h.at, h.to) <= EDGE_HIT;
        return (
          Math.hypot(point.x - h.at.x, point.y - h.at.y) <=
          (h.type === "rotate"
            ? ROTATE_RADIUS
            : h.type === "radius"
              ? RADIUS_HANDLE_SIZE + 2
              : HANDLE_HIT)
        );
      }) ?? null
    );
  };

  // Registered after setupPanZoom and before setupSelection: a press on a
  // handle is claimed here, so selection doesn't also handle it.
  host.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || isClaimed(e)) return;
      const handle = handleAt(pointerAt(e));
      if (!handle) return;
      claim(e);
      host.setPointerCapture(e.pointerId);

      const single = isSingleLeaf();
      const origins = new Map(
        [...selected].map((i) => [
          i,
          {
            x: i.x,
            y: i.y,
            sx: i.sx,
            sy: i.sy,
            rotation: i.rotation,
            frame: { ...i.frame },
            resize: i instanceof BoardText ? i.resize : undefined,
          },
        ]),
      );
      const frame = getFrame();
      const center = midpoint(frame[0], frame[2]);
      const rotation = single ? [...selected][0].rotation : 0;
      const i = handle.index;
      const targets = snapTargets(images, groups, selected, world, {
        width: host.clientWidth,
        height: host.clientHeight,
      });

      if (handle.type === "radius") {
        const [image] = selected;
        const along = sideDirections(frame, i);
        const corner = frame[i];
        drag = {
          type: "radius",
          image,
          index: i,
          radii: image.cornerRadii(),
          corner,
          along,
          start: insetOf(toWorld(pointerAt(e)), corner, along),
        };
      } else if (handle.type === "rotate") {
        const start = toWorld(pointerAt(e));
        drag = {
          type: "rotate",
          origins,
          center,
          startAngle: Math.atan2(start.y - center.y, start.x - center.x),
          turned: 0,
          single,
        };
      } else {
        // The box around the images, which scale by it; a group's padding
        // and border put the frame out from it.
        const box = single
          ? frame
          : rectCorners(boundsOf([...selected].flatMap((i) => i.corners())));
        const margins = {
          left: box[0].x - frame[0].x,
          top: box[0].y - frame[0].y,
          right: frame[2].x - box[2].x,
          bottom: frame[2].y - box[2].y,
        };
        const edge = (corners: Point[], j: number) =>
          midpoint(corners[j], corners[(j + 1) % 4]);
        const [on, from] =
          handle.type === "corner"
            ? [box[i], frame[i]]
            : [edge(box, i), edge(frame, i)];
        drag = {
          type: handle.type,
          origins,
          handle: on,
          opposite:
            handle.type === "corner"
              ? box[(i + 2) % 4]
              : edge(box, (i + 2) % 4),
          center: midpoint(box[0], box[2]),
          frame: box,
          shift: { x: from.x - on.x, y: from.y - on.y },
          margins,
          rotation,
          // Edges 1 and 3 are the left and right sides.
          axis: i % 2 ? "x" : "y",
          single,
          targets,
          guides: [],
        };
      }
      host.style.cursor = handle.cursor;
    },
    { signal },
  );

  host.addEventListener(
    "pointermove",
    (e) => {
      if (!drag) {
        host.style.cursor = handleAt(pointerAt(e))?.cursor ?? "";
        return;
      }
      const point = pointerAt(e);
      applyDrag(point, e);
      if (drag.type === "corner" || drag.type === "edge") {
        const keys = { altKey: e.altKey, shiftKey: e.shiftKey };
        autoPan.follow(point, () => {
          if (drag?.type !== "corner" && drag?.type !== "edge") return;
          // Images that came on screen can be snapped to.
          drag.targets = snapTargets(images, groups, selected, world, {
            width: host.clientWidth,
            height: host.clientHeight,
          });
          applyDrag(point, keys);
        });
      }
    },
    { signal },
  );

  // Applies the drag for the pointer at the screen point; takes the event
  // for its Alt and Shift keys.
  const applyDrag = (
    point: Point,
    e: { altKey: boolean; shiftKey: boolean },
  ) => {
    if (!drag) return;
    const pointer = toWorld(point);

    if (drag.type === "radius") {
      const { image, index, radii } = drag;
      const inset = insetOf(pointer, drag.corner, drag.along);
      const max = Math.min(image.width, image.height) / 2;
      const r = Math.round(
        Math.min(Math.max(radii[index] + inset - drag.start, 0), max),
      );
      image.radii = e.altKey
        ? (radii.map((v, j) => (j === index ? r : v)) as Radii)
        : [r, r, r, r];
      return;
    }

    if (drag.type === "rotate") {
      const { center } = drag;
      let delta =
        Math.atan2(pointer.y - center.y, pointer.x - center.x) -
        drag.startAngle;
      if (e.shiftKey) {
        // One image snaps its own angle; a group snaps the turn.
        const base = drag.single ? [...drag.origins.values()][0].rotation : 0;
        delta = Math.round((base + delta) / ROTATE_STEP) * ROTATE_STEP - base;
      }
      const cos = Math.cos(delta);
      const sin = Math.sin(delta);
      for (const [image, o] of drag.origins) {
        const dx = o.x - center.x;
        const dy = o.y - center.y;
        image.x = center.x + dx * cos - dy * sin;
        image.y = center.y + dx * sin + dy * cos;
        image.rotation = o.rotation + delta;
      }
      drag.turned = delta;
      return;
    }

    const anchor = e.altKey ? drag.center : drag.opposite;
    // Where the pointer puts the handle, so the frame's follows it.
    const target = { x: pointer.x - drag.shift.x, y: pointer.y - drag.shift.y };
    // Handle and pointer from the anchor, along the frame's axes.
    const from = rotate(
      { x: drag.handle.x - anchor.x, y: drag.handle.y - anchor.y },
      -drag.rotation,
    );
    const to = rotate(
      { x: target.x - anchor.x, y: target.y - anchor.y },
      -drag.rotation,
    );
    let kx = 1;
    let ky = 1;
    if (drag.type === "edge") {
      const k =
        drag.axis === "x"
          ? atLeast(to.x / from.x, from.x)
          : atLeast(to.y / from.y, from.y);
      if (e.shiftKey) {
        kx = k;
        ky = k;
      } else if (drag.axis === "x") {
        kx = k;
      } else {
        ky = k;
      }
    } else if (e.shiftKey || hasLayoutGroup()) {
      // Pointer travel projected onto the anchor → handle line.
      const k = atLeast(
        (to.x * from.x + to.y * from.y) /
          (from.x * from.x + from.y * from.y || 1),
        Math.hypot(from.x, from.y),
      );
      kx = k;
      ky = k;
    } else {
      kx = atLeast(to.x / from.x, from.x);
      ky = atLeast(to.y / from.y, from.y);
    }
    const size = gridSnap();
    const { targets, margins } = drag;
    const threshold = snapThreshold(world);
    const snap = (value: number, axis: Axis) =>
      size
        ? snapToGrid(value, size)
        : nearestLine(value, axis, targets, threshold);
    [kx, ky] = snapScale(
      drag.frame,
      anchor,
      drag.rotation,
      kx,
      ky,
      e.shiftKey || hasLayoutGroup()
        ? "ratio"
        : drag.type === "edge"
          ? drag.axis
          : "both",
      // The frame's side snaps, the padding and border out from the box's.
      (value, axis) => {
        const out =
          value >= anchor[axis]
            ? margins[axis === "x" ? "right" : "bottom"]
            : -margins[axis === "x" ? "left" : "top"];
        const line = snap(value + out, axis);
        return line === null ? null : line - out;
      },
    );
    for (const [image, o] of drag.origins) {
      if (image instanceof BoardText) {
        image.frame = { ...o.frame };
        image.resize = o.resize!;
      }
      scaleImage(image, o, anchor, drag.rotation, kx, ky);
      // Text takes the scale as its frame, at once, so its lines wrap and
      // its height fits as it goes.
      image.settle();
    }
    drag.guides = alignmentGuides(selectionFrame(), targets);
  };

  const endDrag = () => {
    autoPan.stop();
    if (!drag) return;
    drag = null;
    host.style.cursor = "";
    commit();
  };
  host.addEventListener("pointerup", endDrag, { signal });
  host.addEventListener("pointercancel", endDrag, { signal });

  const draw = () => {
    if (selected.size === 0) {
      label.hidden = true;
      return;
    }
    const corners = getFrame().map(toScreen);
    if (!isSingleLeaf()) {
      overlay.poly(corners).stroke({ width: 1, color: SELECTION_COLOR });
    }
    if (drag?.type === "corner" || drag?.type === "edge") {
      drawGuides(overlay, drag.guides, world);
    }
    // Squares turned with the frame.
    const angle = Math.atan2(
      corners[1].y - corners[0].y,
      corners[1].x - corners[0].x,
    );
    for (const handle of getHandles()) {
      if (handle.type === "corner") drawSquare(overlay, handle.at, angle);
      if (handle.type === "radius") {
        overlay
          .circle(handle.at.x, handle.at.y, RADIUS_HANDLE_SIZE)
          .fill(0xffffff)
          .stroke({ width: 1, color: SELECTION_COLOR });
      }
    }

    // One image: its angle. A group: how far it turned.
    const [first] = selected;
    if (drag?.type === "radius") {
      // `i18n.t`: this runs outside React.
      label.textContent = i18n.t("board.cornerRadius", {
        value: drag.image.radii[drag.index],
      });
    } else if (drag?.type === "rotate") {
      label.textContent = `${toDegrees(drag.single ? first.rotation : drag.turned)}°`;
    } else if (isSingleLeaf()) {
      label.textContent = sizeText(first.width, first.height);
    } else {
      const { left, top, right, bottom } = selectionFrame();
      label.textContent = sizeText(right - left, bottom - top);
    }
    // Centered outside the side facing down the most, and turned with it,
    // so the text is never tilted past 45°.
    const center = midpoint(corners[0], corners[2]);
    let mid = center;
    let normal = { x: 0, y: 1 };
    for (let i = 0; i < 4; i++) {
      const m = midpoint(corners[i], corners[(i + 1) % 4]);
      const length = Math.hypot(m.x - center.x, m.y - center.y) || 1;
      const n = { x: (m.x - center.x) / length, y: (m.y - center.y) / length };
      if (i === 0 || n.y > normal.y) {
        mid = m;
        normal = n;
      }
    }
    const rect = host.getBoundingClientRect();
    const tilt = Math.atan2(normal.y, normal.x) - Math.PI / 2;
    label.style.left = `${rect.left + mid.x + normal.x * LABEL_GAP}px`;
    label.style.top = `${rect.top + mid.y + normal.y * LABEL_GAP}px`;
    // Turns around its top center, which sits on the point above.
    label.style.transform = `rotate(${tilt}rad) translateX(-50%)`;
    label.style.transformOrigin = "0 0";
    label.hidden = false;
  };

  return {
    draw,
    hide: () => (label.hidden = true),
    // Whether the screen point is on a handle, where the cursor shows it.
    isOverHandle: (point: Point) => handleAt(point) !== null,
    // The frame's side under the screen point, from its top clockwise, or
    // null when none is there.
    edgeAt: (point: Point) => {
      const handle = handleAt(point);
      return handle?.type === "edge" ? handle.index : null;
    },
  };
}

// Corner handle: a white square centered on the screen point `at`, turned
// by `angle`.
export function drawSquare(overlay: Graphics, at: Point, angle: number) {
  const half = HANDLE_SIZE / 2;
  overlay
    .poly(
      [
        { x: -half, y: -half },
        { x: half, y: -half },
        { x: half, y: half },
        { x: -half, y: half },
      ].map((p) => {
        const q = rotate(p, angle);
        return { x: at.x + q.x, y: at.y + q.y };
      }),
    )
    .fill(0xffffff)
    .stroke({ width: 1, color: SELECTION_COLOR });
}

// Scales `image` from its `origin` by (kx, ky) along the frame's axes, which
// are turned by `rotation`, keeping the world point `anchor` fixed. Images
// turned against the frame can't take that exactly without skewing; they
// get the closest rotation and scale instead.
function scaleImage(
  image: BoardItem,
  origin: Origin,
  anchor: Point,
  rotation: number,
  kx: number,
  ky: number,
) {
  const map = (v: Point) => {
    const local = rotate(v, -rotation);
    return rotate({ x: local.x * kx, y: local.y * ky }, rotation);
  };
  const center = map({ x: origin.x - anchor.x, y: origin.y - anchor.y });
  image.x = anchor.x + center.x;
  image.y = anchor.y + center.y;
  // Where the image's own axes (scaled) end up.
  const axisX = map(rotate({ x: origin.sx, y: 0 }, origin.rotation));
  const axisY = map(rotate({ x: 0, y: origin.sy }, origin.rotation));
  let turned = Math.atan2(axisX.y, axisX.x);
  let sx = Math.hypot(axisX.x, axisX.y);
  // Pointing back: keep the angle and flip the scale instead, so a flip
  // doesn't show up as a half turn.
  if (Math.abs(wrapAngle(turned - origin.rotation)) > Math.PI / 2) {
    turned += Math.PI;
    sx = -sx;
  }
  image.rotation = wrapAngle(turned);
  image.sx = sx;
  image.sy = axisY.x * -Math.sin(turned) + axisY.y * Math.cos(turned);
}

// Snap for a resize: adjusts (kx, ky) so the frame's axis-aligned box lands
// on the lines `snap` gives (grid lines, or other images' sides and centers)
// on the side that moves (the one farther from `anchor`). `snap` returns the
// line a world coordinate snaps to on that axis, or null for none. `vary` is
// what the drag changes: kx or ky alone, both freely, or both as one ratio.
// One factor snaps the axis it moves the most, of those that snap. Falls back
// to (kx, ky) when snapping would collapse the frame.
function snapScale(
  frame: Point[],
  anchor: Point,
  rotation: number,
  kx: number,
  ky: number,
  vary: "x" | "y" | "both" | "ratio",
  snap: (value: number, axis: Axis) => number | null,
): [number, number] {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  // Frame corners from the anchor, along the frame's axes.
  const local = frame.map((p) =>
    rotate({ x: p.x - anchor.x, y: p.y - anchor.y }, -rotation),
  );
  // Per world axis: the moving side of the box sits at anchor + a·kx + b·ky
  // (its corner for the current factors), and `target` is that offset
  // snapped, or null when it doesn't snap.
  const [x, y] = (["x", "y"] as const).map((axis) => {
    const terms = local.map((l) =>
      axis === "x"
        ? { a: l.x * cos, b: -l.y * sin }
        : { a: l.x * sin, b: l.y * cos },
    );
    const offsets = terms.map((t) => t.a * kx + t.b * ky);
    const max = Math.max(...offsets);
    const min = Math.min(...offsets);
    const offset = max >= -min ? max : min;
    const at = anchor[axis];
    const line = snap(at + offset, axis);
    return {
      ...terms[offsets.indexOf(offset)],
      target: line === null ? null : line - at,
    };
  });
  // Of the axes that snap, the one `factor` moves the most; x on a tie.
  const pick = (factor: (s: typeof x) => number) =>
    [x, y]
      .filter((s) => s.target !== null && factor(s))
      .sort((p, q) => Math.abs(factor(q)) - Math.abs(factor(p)))[0];

  let nx = kx;
  let ny = ky;
  if (vary === "x") {
    const s = pick((s) => s.a);
    if (s) nx = (s.target! - s.b * ky) / s.a;
  } else if (vary === "y") {
    const s = pick((s) => s.b);
    if (s) ny = (s.target! - s.a * kx) / s.b;
  } else if (vary === "ratio") {
    const s = pick((s) => s.a + s.b);
    if (s) nx = ny = s.target! / (s.a + s.b);
  } else if (x.target !== null || y.target !== null) {
    // Both sides at once: a·kx + b·ky = target on each axis. An axis that
    // doesn't snap keeps its side where it is.
    const tx = x.target ?? x.a * kx + x.b * ky;
    const ty = y.target ?? y.a * kx + y.b * ky;
    const det = x.a * y.b - x.b * y.a;
    if (Math.abs(det) > 1e-9) {
      nx = (tx * y.b - x.b * ty) / det;
      ny = (x.a * ty - tx * y.a) / det;
    }
  }
  const width = Math.hypot(frame[1].x - frame[0].x, frame[1].y - frame[0].y);
  const height = Math.hypot(frame[2].x - frame[1].x, frame[2].y - frame[1].y);
  if (Math.abs(nx) * width < MIN_SIDE || Math.abs(ny) * height < MIN_SIDE) {
    return [kx, ky];
  }
  return [nx, ny];
}

// Scale factor `k` for a frame side of `side` board px, kept off zero so
// the side stays at least MIN_SIDE long; its sign (the flip) stays.
export function atLeast(k: number, side: number) {
  const min = MIN_SIDE / (Math.abs(side) || 1);
  return Math.abs(k) >= min ? k : k < 0 ? -min : min;
}

export function rotate(p: Point, angle: number) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
}

// Radians in (-π, π].
function wrapAngle(radians: number) {
  const a = radians % (2 * Math.PI);
  if (a > Math.PI) return a - 2 * Math.PI;
  if (a <= -Math.PI) return a + 2 * Math.PI;
  return a;
}

// Board size, with up to two decimals.
function sizeText(width: number, height: number) {
  const round = (v: number) => Math.round(v * 100) / 100;
  return `${round(width)} × ${round(height)}`;
}

// Radians to whole degrees in (-180, 180].
function toDegrees(radians: number) {
  const degrees = Math.round((radians * 180) / Math.PI) % 360;
  if (degrees > 180) return degrees - 360;
  if (degrees <= -180) return degrees + 360;
  return degrees;
}

// Unit vectors from corner `index` of `corners` (clockwise) along its two
// sides.
function sideDirections(corners: Point[], index: number): [Point, Point] {
  const corner = corners[index];
  return [corners[(index + 1) % 4], corners[(index + 3) % 4]].map((p) => {
    const length = Math.hypot(p.x - corner.x, p.y - corner.y) || 1;
    return { x: (p.x - corner.x) / length, y: (p.y - corner.y) / length };
  }) as [Point, Point];
}

// How far `p` is in from `corner`, averaged over the two sides' directions
// `along`.
function insetOf(p: Point, corner: Point, along: [Point, Point]) {
  const dx = p.x - corner.x;
  const dy = p.y - corner.y;
  return (
    (dx * along[0].x + dy * along[0].y + dx * along[1].x + dy * along[1].y) / 2
  );
}

export function distanceToSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(
    0,
    Math.min(
      1,
      ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
    ),
  );
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function midpoint(a: Point, b: Point) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

const resizeCursors = new Map<number, string>();

// Straight double arrow along `degrees`, the direction of a handle, rounded
// to 5° so few are built. Falls back to the closest built-in arrow.
export function resizeCursor(degrees: number) {
  const d = (((Math.round(degrees / 5) * 5) % 180) + 180) % 180;
  let cursor = resizeCursors.get(d);
  if (!cursor) {
    const arrow = "M3 12l5-5v3.5h8V7l5 5-5 5v-3.5H8V17z";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g transform="rotate(${d} 12 12)"><path d="${arrow}" fill="black" stroke="white" stroke-width="2" stroke-linejoin="round" paint-order="stroke"/></g></svg>`;
    const fallback =
      d < 22.5 || d >= 157.5
        ? "ew-resize"
        : d < 67.5
          ? "nwse-resize"
          : d < 112.5
            ? "ns-resize"
            : "nesw-resize";
    cursor = `url('data:image/svg+xml,${encodeURIComponent(svg)}') 12 12, ${fallback}`;
    resizeCursors.set(d, cursor);
  }
  return cursor;
}

const rotateCursors = new Map<number, string>();

// Curved double arrow turned to `degrees`, rounded to 15° so few are built.
export function rotateCursor(degrees: number) {
  const d = (((Math.round(degrees / 15) * 15) % 360) + 360) % 360;
  let cursor = rotateCursors.get(d);
  if (!cursor) {
    const arc = "M7 16.5A9.5 9.5 0 0 1 16.5 7";
    const heads = "M3.5 14.5 7 19.5l3.5-5zM14.5 3.5 19.5 7l-5 3.5z";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g transform="rotate(${d} 12 12)"><path d="${arc}" fill="none" stroke="white" stroke-width="4.5"/><path d="${heads}" fill="white" stroke="white" stroke-width="2.5" stroke-linejoin="round"/><path d="${arc}" fill="none" stroke="black" stroke-width="1.8"/><path d="${heads}" fill="black"/></g></svg>`;
    cursor = `url('data:image/svg+xml,${encodeURIComponent(svg)}') 12 12, crosshair`;
    rotateCursors.set(d, cursor);
  }
  return cursor;
}
