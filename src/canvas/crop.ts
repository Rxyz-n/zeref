import type { Container, Graphics } from "pixi.js";

import { BoardImage, type Content } from "./board-image";
import type { BoardItem } from "./board-item";
import { claim, isClaimed } from "./claim";
import { boundsOf, clipPolygon, type Point, type Rect } from "./geometry";
import { snapToGrid, type GridSnap } from "./grid";
import type { Groups } from "./groups";
import { SELECTION_COLOR } from "./selection";
import {
  alignmentGuides,
  drawGuides,
  GUIDE_COLOR,
  nearestLine,
  snapTargets,
  snapThreshold,
  type Axis,
  type Guide,
} from "./snap";
import {
  atLeast,
  distanceToSegment,
  drawSquare,
  EDGE_HIT,
  midpoint,
  resizeCursor,
  rotate,
  ROTATE_OFFSET,
  ROTATE_RADIUS,
  ROTATE_STEP,
  rotateCursor,
} from "./transform";
import { zoomOf } from "./viewport";

// Smallest crop side, in screen px.
const MIN_CROP_SIDE = 8;
// Crop handles, in screen px: L-shaped corners and bars at side centers,
// unlike the transform frame's dots, so crop mode is easy to tell apart.
const HANDLE_LENGTH = 10;
const HANDLE_WIDTH = 4;
// Dashed frame border, in screen px.
const DASH = 4;
const DASH_GAP = 3;
// Crop sides and image sides snap together within this distance, in
// screen px.
const SNAP_DISTANCE = 6;
// Corners grab the pointer within this distance, in screen px.
const CORNER_HIT = 10;

// Figma-style crop of one selected image. Double-click enters; while
// cropping the whole image shows, dimmed outside the crop frame.
// - Corner or side of the frame: resize the crop. Its sides snap to the
//   image's sides, and while the item isn't turned off the board's axes,
//   to the grid (snap on) or to other items' sides and centers (snap off).
// - Corner or side of the image: scale the image under the frame. Shift:
//   keep the ratio. The moving sides snap to the frame's sides and center.
// - Just outside a corner of the image: rotate the image under the frame,
//   around its center. It snaps square to the frame. Shift: 15° steps.
// - Inside the image or the frame: move the image under the frame, even
//   past it; the frame shows empty space where the image doesn't reach.
//   The image's sides and center snap to the frame's; turned against the
//   frame, its bounding box's do.
// - Enter, Escape or a click outside all of these: apply and exit.
// Registered after setupPanZoom and before setupTransform: while cropping it
// stops the pointer events, so transform and selection don't handle them.
// On exit, `commit` records the whole crop as one undo step.
// Returns whether crop mode is on, the image being cropped, `exit`, and a
// function that draws it into `overlay`; call it every frame instead of the
// selection and transform.
export function setupCrop(
  host: HTMLElement,
  world: Container,
  images: BoardItem[],
  groups: Groups,
  selected: Set<BoardItem>,
  overlay: Graphics,
  commit: () => void,
  gridSnap: GridSnap,
  signal: AbortSignal,
) {
  // The image draws whole while cropping, and on top (see group-layers.ts).
  let editing: { image: BoardImage } | null = null;
  // Each drag keeps the image as it was at the press, and works from that.
  let drag:
    | {
        type: "resize";
        // Frame corner i or side i (clockwise from top-left / top).
        corner: boolean;
        index: number;
        x: number;
        y: number;
        frame: { width: number; height: number };
        content: Content;
        // Boxes of the other items on screen the frame snaps to.
        targets: Rect[];
        guides: Guide[];
      }
    | {
        type: "scale";
        // Image corner i or side i (clockwise from top-left / top).
        corner: boolean;
        index: number;
        content: Content;
      }
    | {
        type: "rotate";
        // Pointer angle around the image center at the press, in local
        // units.
        startAngle: number;
        content: Content;
      }
    | {
        type: "move";
        // Local point of the press.
        start: Point;
        content: Content;
      }
    | null = null;

  const toScreen = (p: Point) => ({
    x: world.x + p.x * world.scale.x,
    y: world.y + p.y * world.scale.y,
  });
  const pointerWorld = (e: PointerEvent | MouseEvent) => {
    const rect = host.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left - world.x) / world.scale.x,
      y: (e.clientY - rect.top - world.y) / world.scale.y,
    };
  };
  const screenPoint = (e: MouseEvent) => {
    const rect = host.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const start = (image: BoardImage) => {
    // A GIF or video holds the frame shown: there is no playback while
    // cropping (no bar, no keys) to pause it with.
    image.pause();
    image.showWhole = true;
    editing = { image };
  };

  const exit = () => {
    if (!editing) return;
    const { image } = editing;
    image.showWhole = false;
    editing = null;
    drag = null;
    host.style.cursor = "";
    commit();
  };

  // Something to drag under the screen point, checked in this order: frame
  // corners, frame sides, image corners, image sides, rotate zones outside
  // the image corners.
  const handleAt = (image: BoardImage, point: Point) => {
    const toScreenLocal = (p: Point) => toScreen(image.toWorld(p));
    const frame = image.frameCorners().map(toScreenLocal);
    const whole = image.contentCorners().map(toScreenLocal);
    const angle = (p: Point, center: Point) =>
      (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI;
    const near = (p: Point, at: Point, distance: number) =>
      Math.hypot(p.x - at.x, p.y - at.y) <= distance;

    const frameCenter = midpoint(frame[0], frame[2]);
    for (let index = 0; index < 4; index++) {
      const at = frame[index];
      if (near(point, at, CORNER_HIT)) {
        const cursor = resizeCursor(angle(at, frameCenter));
        return { type: "frame-corner", index, cursor } as const;
      }
    }
    for (let index = 0; index < 4; index++) {
      const at = frame[index];
      const to = frame[(index + 1) % 4];
      if (distanceToSegment(point, at, to) <= EDGE_HIT) {
        const cursor = resizeCursor(angle(midpoint(at, to), frameCenter));
        return { type: "frame-side", index, cursor } as const;
      }
    }
    const center = midpoint(whole[0], whole[2]);
    for (let index = 0; index < 4; index++) {
      const at = whole[index];
      if (near(point, at, CORNER_HIT)) {
        const cursor = resizeCursor(angle(at, center));
        return { type: "image-corner", index, cursor } as const;
      }
    }
    for (let index = 0; index < 4; index++) {
      const at = whole[index];
      const to = whole[(index + 1) % 4];
      if (distanceToSegment(point, at, to) <= EDGE_HIT) {
        const cursor = resizeCursor(angle(midpoint(at, to), center));
        return { type: "image-side", index, cursor } as const;
      }
    }
    for (let index = 0; index < 4; index++) {
      const at = whole[index];
      const length = Math.hypot(at.x - center.x, at.y - center.y) || 1;
      const zone = {
        x: at.x + ((at.x - center.x) / length) * ROTATE_OFFSET,
        y: at.y + ((at.y - center.y) / length) * ROTATE_OFFSET,
      };
      if (near(point, zone, ROTATE_RADIUS)) {
        const cursor = rotateCursor(angle(at, center) + 135);
        return { type: "rotate", index, cursor } as const;
      }
    }
    return null;
  };

  // Whether the world point is on the image or inside the frame.
  const grabs = (image: BoardImage, p: Point) => {
    const { u, v } = image.contentFraction(image.toLocal(p));
    return image.contains(p.x, p.y) || (u >= 0 && u <= 1 && v >= 0 && v <= 1);
  };

  host.addEventListener(
    "dblclick",
    (e) => {
      if (editing || selected.size !== 1) return;
      const [image] = selected;
      const p = pointerWorld(e);
      // Only images and videos crop. A pending image has no asset to crop
      // (see BoardImage.pending).
      if (!(image instanceof BoardImage) || image.isPending) return;
      if (image.contains(p.x, p.y)) start(image);
    },
    { signal },
  );

  host.addEventListener(
    "pointerdown",
    (e) => {
      if (!editing || e.button !== 0 || isClaimed(e)) return;
      claim(e);
      const { image } = editing;
      const content = { ...image.content };
      const handle = handleAt(image, screenPoint(e));
      const p = pointerWorld(e);
      if (handle) {
        if (handle.type === "frame-corner" || handle.type === "frame-side") {
          drag = {
            type: "resize",
            corner: handle.type === "frame-corner",
            index: handle.index,
            x: image.x,
            y: image.y,
            frame: { ...image.frame },
            content,
            targets: snapTargets(images, groups, selected, world, {
              width: host.clientWidth,
              height: host.clientHeight,
            }),
            guides: [],
          };
        } else if (
          handle.type === "image-corner" ||
          handle.type === "image-side"
        ) {
          drag = {
            type: "scale",
            corner: handle.type === "image-corner",
            index: handle.index,
            content,
          };
        } else {
          const local = image.toLocal(p);
          drag = {
            type: "rotate",
            startAngle: Math.atan2(local.y - content.y, local.x - content.x),
            content,
          };
        }
        host.setPointerCapture(e.pointerId);
        host.style.cursor = handle.cursor;
        return;
      }
      if (grabs(image, p)) {
        host.setPointerCapture(e.pointerId);
        drag = { type: "move", start: image.toLocal(p), content };
        return;
      }
      // Outside the image and the frame: the click only exits.
      exit();
    },
    { signal },
  );

  host.addEventListener(
    "pointermove",
    (e) => {
      if (!editing) return;
      e.stopImmediatePropagation();
      const { image } = editing;
      if (!drag) {
        host.style.cursor =
          handleAt(image, screenPoint(e))?.cursor ??
          (grabs(image, pointerWorld(e)) ? "move" : "");
        return;
      }

      const zoom = zoomOf(world);
      // Screen px to local units, per axis.
      const perX = 1 / (zoom * Math.abs(image.sx));
      const perY = 1 / (zoom * Math.abs(image.sy));
      // Whether the image's sides run along the frame's.
      const turns = drag.content.rotation / (Math.PI / 2);
      const aligned = Math.abs(turns - Math.round(turns)) < 1e-6;

      if (drag.type === "resize") {
        // Local axes of the frame as it was at the press.
        image.x = drag.x;
        image.y = drag.y;
        image.content = drag.content;
        const p = image.toLocal(pointerWorld(e));
        const box = boundsOf(image.contentCorners());
        // Board lines snap only while the item's sides run along the
        // board's axes, so a local side maps to one board line.
        const quarters = image.rotation / (Math.PI / 2);
        const upright = Math.abs(quarters - Math.round(quarters)) < 1e-6;
        const size = gridSnap();
        const threshold = snapThreshold(world);
        const origin = image.toWorld({ x: 0, y: 0 });
        const { targets } = drag;
        // Local side at `v` on `local`, snapped to the closest of the image
        // sides and the grid or other items' lines.
        const snapSide = (v: number, local: Axis) => {
          const per = local === "x" ? perX : perY;
          const sides =
            local === "x" ? [box.left, box.right] : [box.top, box.bottom];
          const own = aligned ? snapTo(v, sides, SNAP_DISTANCE * per) : v;
          if (!upright) return own;
          // Board axis the local one runs along, and board px per unit.
          const unit = image.toWorld(
            local === "x" ? { x: 1, y: 0 } : { x: 0, y: 1 },
          );
          const axis: Axis =
            Math.abs(unit.x - origin.x) > Math.abs(unit.y - origin.y)
              ? "x"
              : "y";
          const scale = unit[axis] - origin[axis];
          const at = origin[axis] + v * scale;
          const line = size
            ? snapToGrid(at, size)
            : nearestLine(at, axis, targets, threshold);
          if (line === null) return own;
          const snapped = v + (line - at) / scale;
          return own !== v && Math.abs(own - v) <= Math.abs(snapped - v)
            ? own
            : snapped;
        };
        const minX = MIN_CROP_SIDE * perX;
        const minY = MIN_CROP_SIDE * perY;
        let left = -drag.frame.width / 2;
        let right = drag.frame.width / 2;
        let top = -drag.frame.height / 2;
        let bottom = drag.frame.height / 2;
        // Sides moved by corner i: [vertical side, horizontal side].
        const sides = drag.corner
          ? [
              ["left", "top"],
              ["right", "top"],
              ["right", "bottom"],
              ["left", "bottom"],
            ][drag.index]
          : [["top"], ["right"], ["bottom"], ["left"]][drag.index];
        // Free like the move: the frame may reach past the image.
        for (const side of sides) {
          if (side === "left") {
            left = Math.min(snapSide(p.x, "x"), right - minX);
          }
          if (side === "right") {
            right = Math.max(snapSide(p.x, "x"), left + minX);
          }
          if (side === "top") {
            top = Math.min(snapSide(p.y, "y"), bottom - minY);
          }
          if (side === "bottom") {
            bottom = Math.max(snapSide(p.y, "y"), top + minY);
          }
        }
        // (x, y) stays the frame's center: move it, and the image back by
        // as much, so the image stays put on the board.
        const center = { x: (left + right) / 2, y: (top + bottom) / 2 };
        const at = image.toWorld(center);
        image.x = at.x;
        image.y = at.y;
        image.frame = { width: right - left, height: bottom - top };
        image.content = {
          ...drag.content,
          x: drag.content.x - center.x,
          y: drag.content.y - center.y,
        };
        drag.guides = upright
          ? alignmentGuides(boundsOf(image.corners()), targets)
          : [];
        return;
      }

      const p = image.toLocal(pointerWorld(e));
      const o = drag.content;

      if (drag.type === "move") {
        // The frame stays put on the board; the image slides under it.
        let dx = p.x - drag.start.x;
        let dy = p.y - drag.start.y;
        // Turned against the frame, the image snaps by its bounding box.
        image.content = { ...o, x: o.x + dx, y: o.y + dy };
        const box = boundsOf(image.contentCorners());
        const hw = image.frame.width / 2;
        const hh = image.frame.height / 2;
        dx += snapShift(
          lineGaps(box.left, box.right, hw),
          SNAP_DISTANCE * perX,
        );
        dy += snapShift(
          lineGaps(box.top, box.bottom, hh),
          SNAP_DISTANCE * perY,
        );
        image.content = { ...o, x: o.x + dx, y: o.y + dy };
        return;
      }

      if (drag.type === "rotate") {
        const angle = Math.atan2(p.y - o.y, p.x - o.x);
        let rotation = o.rotation + angle - drag.startAngle;
        // Steps of the image's turn inside the frame.
        if (e.shiftKey) {
          rotation = Math.round(rotation / ROTATE_STEP) * ROTATE_STEP;
        } else {
          // Square to the frame when the pointer is that close on screen
          // to where it would be.
          const square = Math.round(rotation / (Math.PI / 2)) * (Math.PI / 2);
          const center = toScreen(image.toWorld(o));
          const pointer = screenPoint(e);
          const radius = Math.hypot(pointer.x - center.x, pointer.y - center.y);
          if (Math.abs(rotation - square) * radius <= SNAP_DISTANCE) {
            rotation = square;
          }
        }
        image.content = { ...o, rotation };
        return;
      }

      // Scale: the image corner or side across from the dragged one stays
      // put. Vectors are in the image's own axes.
      image.content = o;
      const corners = image.contentCorners();
      const { corner, index } = drag;
      const pick = (i: number) =>
        corner ? corners[i] : midpoint(corners[i], corners[(i + 1) % 4]);
      const handle = pick(index);
      const anchor = pick((index + 2) % 4);
      const from = rotate(
        { x: handle.x - anchor.x, y: handle.y - anchor.y },
        -o.rotation,
      );
      const to = rotate({ x: p.x - anchor.x, y: p.y - anchor.y }, -o.rotation);
      let kx: number;
      let ky: number;
      if (!corner) {
        // Sides 1 and 3 are the left and right sides.
        const k =
          index % 2
            ? atLeast(to.x / from.x, from.x)
            : atLeast(to.y / from.y, from.y);
        kx = e.shiftKey || index % 2 ? k : 1;
        ky = e.shiftKey || !(index % 2) ? k : 1;
      } else if (e.shiftKey) {
        // Pointer travel projected onto the anchor → corner line.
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
      if (aligned) {
        // The dragged point snaps to the frame's sides and center, on the
        // local axes it moves along. Vectors here are in local axes.
        const step = rotate(from, o.rotation);
        const moved = rotate({ x: from.x * kx, y: from.y * ky }, o.rotation);
        // Float error stands in for 0 on a turned image.
        const tiny = 1e-6 * Math.hypot(from.x, from.y);
        const gap = (axis: Axis, half: number, per: number) =>
          Math.abs(step[axis]) > tiny
            ? snapShift(
                [-half, 0, half].map((t) => anchor[axis] + moved[axis] - t),
                SNAP_DISTANCE * per,
              )
            : 0;
        const gx = gap("x", image.frame.width / 2, perX);
        const gy = gap("y", image.frame.height / 2, perY);
        if (e.shiftKey) {
          // One factor: from the axis that snaps closer on screen.
          const k =
            gx && (!gy || Math.abs(gx) / perX <= Math.abs(gy) / perY)
              ? (moved.x + gx) / step.x
              : gy
                ? (moved.y + gy) / step.y
                : kx;
          kx = atLeast(k, Math.hypot(from.x, from.y));
          ky = kx;
        } else {
          const back = rotate(
            { x: moved.x + gx, y: moved.y + gy },
            -o.rotation,
          );
          if (Math.abs(from.x) > tiny) kx = atLeast(back.x / from.x, from.x);
          if (Math.abs(from.y) > tiny) ky = atLeast(back.y / from.y, from.y);
        }
      }
      const offset = rotate(
        { x: o.x - anchor.x, y: o.y - anchor.y },
        -o.rotation,
      );
      const center = rotate({ x: offset.x * kx, y: offset.y * ky }, o.rotation);
      image.content = {
        ...o,
        x: anchor.x + center.x,
        y: anchor.y + center.y,
        sx: o.sx * kx,
        sy: o.sy * ky,
      };
    },
    { signal },
  );

  const endDrag = () => {
    if (!drag) return;
    drag = null;
    host.style.cursor = "";
  };
  host.addEventListener("pointerup", endDrag, { signal });
  host.addEventListener("pointercancel", endDrag, { signal });

  // Registered before setupSelection's, so Escape doesn't also clear the
  // selection.
  window.addEventListener(
    "keydown",
    (e) => {
      if (!editing) return;
      // Not when the Escape closed a menu, popover or dialog, which cancels
      // it.
      if (e.key === "Enter" || (e.key === "Escape" && !e.defaultPrevented)) {
        e.stopImmediatePropagation();
        exit();
      }
    },
    { signal },
  );

  const draw = () => {
    if (!editing) return;
    const { image } = editing;
    const toScreenLocal = (p: Point) => toScreen(image.toWorld(p));
    const whole = image.contentCorners();
    const hw = image.frame.width / 2;
    const hh = image.frame.height / 2;
    // Dim the image outside the frame: up to four bands, in local units.
    const middle = clipPolygon(
      clipPolygon(whole, "y", -hh, false),
      "y",
      hh,
      true,
    );
    for (const band of [
      clipPolygon(whole, "y", -hh, true),
      clipPolygon(whole, "y", hh, false),
      clipPolygon(middle, "x", -hw, true),
      clipPolygon(middle, "x", hw, false),
    ]) {
      if (band.length >= 3) overlay.poly(band.map(toScreenLocal));
    }
    overlay.fill({ color: 0x000000, alpha: 0.5 });

    const outer = whole.map(toScreenLocal);
    const inner = image.frameCorners().map(toScreenLocal);
    overlay
      .poly(outer)
      .stroke({ width: 1, color: SELECTION_COLOR, alpha: 0.5 });
    // Dashed frame: dashes restart at each corner.
    for (let i = 0; i < 4; i++) {
      const from = inner[i];
      const to = inner[(i + 1) % 4];
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      for (let t = 0; t < length; t += DASH + DASH_GAP) {
        const a = along(from, to, t);
        const b = along(from, to, Math.min(t + DASH, length));
        overlay.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
    }
    overlay.stroke({ width: 1, color: SELECTION_COLOR });
    if (drag?.type === "resize") drawGuides(overlay, drag.guides, world);
    // While dragging: image lines lined up with the frame's, each spanning
    // only the image and the frame, turned with the item.
    if (drag) {
      const guides = alignmentGuides(boundsOf(whole), [
        { left: -hw, top: -hh, right: hw, bottom: hh },
      ]);
      for (const { axis, at, from, to } of guides) {
        const a = toScreenLocal(
          axis === "x" ? { x: at, y: from } : { x: from, y: at },
        );
        const b = toScreenLocal(
          axis === "x" ? { x: at, y: to } : { x: to, y: at },
        );
        overlay.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
      if (guides.length) overlay.stroke({ width: 1, color: GUIDE_COLOR });
    }

    // Frame handles sit just outside the frame: each side's handles are
    // pushed out along that side's outward normal.
    const center = midpoint(inner[0], inner[2]);
    const offset = HANDLE_WIDTH / 2;
    const normals = inner.map((from, i) => {
      const to = inner[(i + 1) % 4];
      const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      let nx = (to.y - from.y) / length;
      let ny = -(to.x - from.x) / length;
      const mid = midpoint(from, to);
      if (nx * (mid.x - center.x) + ny * (mid.y - center.y) < 0) {
        nx = -nx;
        ny = -ny;
      }
      return { x: nx * offset, y: ny * offset };
    });
    const shift = (p: Point, ...by: Point[]) =>
      by.reduce((q, n) => ({ x: q.x + n.x, y: q.y + n.y }), p);
    for (let i = 0; i < 4; i++) {
      const at = inner[i];
      const next = inner[(i + 1) % 4];
      const prev = inner[(i + 3) % 4];
      // Side i runs from corner i to i + 1; side i - 1 ends at corner i.
      const inNormal = normals[(i + 3) % 4];
      const outNormal = normals[i];
      const a = shift(toward(at, prev, HANDLE_LENGTH), inNormal);
      const corner = shift(at, inNormal, outNormal);
      const b = shift(toward(at, next, HANDLE_LENGTH), outNormal);
      overlay.moveTo(a.x, a.y).lineTo(corner.x, corner.y).lineTo(b.x, b.y);
      const mid = midpoint(at, next);
      const c = shift(toward(mid, at, HANDLE_LENGTH / 2), outNormal);
      const d = shift(toward(mid, next, HANDLE_LENGTH / 2), outNormal);
      overlay.moveTo(c.x, c.y).lineTo(d.x, d.y);
    }
    overlay.stroke({
      width: HANDLE_WIDTH,
      color: SELECTION_COLOR,
      join: "miter",
    });

    // Image corner squares, turned with the image. Skipped where a frame
    // corner covers them: the frame corner takes the pointer there.
    const angle = Math.atan2(outer[1].y - outer[0].y, outer[1].x - outer[0].x);
    for (const at of outer) {
      const covered = inner.some(
        (p) => Math.hypot(p.x - at.x, p.y - at.y) <= CORNER_HIT,
      );
      if (!covered) drawSquare(overlay, at, angle);
    }
  };

  return {
    isCropping: () => editing !== null,
    // The image being cropped, if any.
    image: () => editing?.image ?? null,
    exit,
    draw,
  };
}

// Point `distance` px from `from` toward `to`.
function along(from: Point, to: Point, distance: number) {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const k = distance / length;
  return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
}

// Point `length` px from `from` toward `to`, at most half way.
function toward(from: Point, to: Point, length: number) {
  const d = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return along(from, to, Math.min(length, d / 2));
}

// Gaps from each of a box's sides and center, `lo` to `hi` on one axis,
// to each of the frame's (±`half` and 0), for snapShift.
function lineGaps(lo: number, hi: number, half: number) {
  return [lo, (lo + hi) / 2, hi].flatMap((v) =>
    [-half, 0, half].map((t) => v - t),
  );
}

// `value` moved to the closest of `targets` within `distance`.
function snapTo(value: number, targets: number[], distance: number) {
  return (
    snapShift(
      targets.map((t) => value - t),
      distance,
    ) + value
  );
}

// Shift that zeroes the smallest of `gaps` (side minus target) within
// `distance`, or 0 when none is that close.
function snapShift(gaps: number[], distance: number) {
  const close = gaps.filter((g) => Math.abs(g) <= distance);
  if (close.length === 0) return 0;
  return -close.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
}
