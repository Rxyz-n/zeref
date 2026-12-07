import type { Container, Graphics } from "pixi.js";

import { isTextField } from "@/lib/dom";
import { isMac } from "@/lib/platform";

import type { AutoPan } from "./auto-pan";
import type { BoardImage } from "./board-image";
import { isClaimed } from "./claim";
import {
  boundsOf,
  intersects,
  rectCorners,
  type Point,
  type Rect,
} from "./geometry";
import { snapBox, type GridSnap } from "./grid";
import { groupFrames, itemsBox, type Groups } from "./groups";
import {
  alignmentGuides,
  drawGuides,
  snapBoxToItems,
  snapTargets,
  snapThreshold,
  type Guide,
} from "./snap";

// iris-400, the app's accent.
export const SELECTION_COLOR = 0x8b7cff;
// Screen px a press must move before it counts as a drag.
const DRAG_THRESHOLD = 3;
// Shift + drag switches the axis it keeps to only once the pointer has gone
// this many times farther along the other one (about 63° off the axis), so
// a wobble doesn't flip it.
const AXIS_SWITCH = 2;

// Ctrl (⌘ on macOS), which picks images past their groups. Not Ctrl on
// macOS, where Ctrl + click is a right-click.
const isDeepKey = (e: { ctrlKey: boolean; metaKey: boolean }) =>
  isMac ? e.metaKey : e.ctrlKey;

// The board's items as clicks pick them, by id: an image, or a group that
// stands for every image in it. The canvas keeps the groups.
export interface ItemPicker {
  // Groups the selected items are directly in.
  context: () => ReadonlySet<string>;
  // Item a click on the image picks: the child it is in of the innermost
  // `context` group it is in, else its outermost group, or itself at the
  // root.
  itemAt: (image: BoardImage, context: ReadonlySet<string>) => string;
  // Selected item the selected image is in: itself, or a group it is in.
  selectedItemOf: (image: BoardImage) => string;
  selectedItems: () => ReadonlySet<string>;
  // Whether the selection is one leaf of the layers tree (an image, GIF or
  // video; later text or a drawing), not a group, even of one.
  isSingleLeaf: () => boolean;
  // Whether the item is directly in a layout group, which keeps it in its
  // rows: dragging the selection leaves it in place.
  isLaidOut: (id: string) => boolean;
  // Selects exactly these items; one inside another of them is left out.
  select: (ids: string[]) => void;
  // Item `id` as hovered, by its images, outlined as the frame of the item
  // when `box` (a group), else as the image's frame.
  outlineOf: (id: string) => Outline;
}

export interface Outline {
  id: string;
  images: BoardImage[];
  box: boolean;
}

// Click selects the image under the pointer; Shift + click toggles it.
// Dragging a selected image moves the whole selection; holding Shift locks
// the move to the axis the pointer has moved most along, and keeps it there
// until the pointer is clearly along the other one. With grid snap on,
// the moved box lands on the grid (hard snap); otherwise its sides and
// center snap to those of the images on screen when close (soft snap, always
// on). Guides show the images it lines up with. Dragging from empty
// space draws a marquee that selects every image it touches; Shift + drag
// adds to the selection; from empty space inside the frame around several
// selected images (as a group's), dragging moves them instead, and a click
// clears them. Alt + drag on an image moves copies of the
// selection and leaves the originals in place, like Figma; a click without
// dragging copies nothing. Escape clears it. Both drags pan the view while
// the pointer is near or past the host's edge. Hovering an unselected image
// outlines it, except while Space is held for panning or the pointer is on a
// transform handle. `commit` records each move as an undo step. An image in
// a group stands for an item (see `ItemPicker`), as in Figma: its outermost
// group, or inside a group a selected item is in, that group's child it is
// in. Clicking, Shift + clicking, marquee, right-click and hover take that
// item. Clicking an already selected image keeps the selected item it is
// in, so a child picked by double-click stays picked. With Ctrl (⌘ on
// macOS), clicking, Shift + clicking and hover take the image itself, past
// every group.
export function setupSelection(
  host: HTMLElement,
  world: Container,
  images: BoardImage[],
  groups: Groups,
  // Shared with setupTransform; changed in place.
  selected: Set<BoardImage>,
  overlay: Graphics,
  commit: () => void,
  autoPan: AutoPan,
  gridSnap: GridSnap,
  isSpaceDown: () => boolean,
  // Screen point on a transform handle of the selection.
  isOverHandle: (point: Point) => boolean,
  // World point on an image still being added. Those can't be picked yet,
  // and hide the images under them, so the point counts as empty space.
  isCovered: (point: Point) => boolean,
  // Replaces the selection with copies of it on top, at the same place.
  duplicate: () => void,
  items: ItemPicker,
  // Fires when a click, marquee, Escape or right-click sets the selection,
  // even to the images it already had.
  onSelect: () => void,
  signal: AbortSignal,
) {
  let drag:
    | {
        type: "move";
        // Screen point of the press, for the drag threshold.
        from: Point;
        // World point of the press.
        start: Point;
        // Latest screen point, to re-apply the move when Shift changes.
        to: Point;
        moved: boolean;
        // Positions of the selected images it moves at the press: not those
        // in layout groups. Empty, the drag moves nothing.
        origins: Map<BoardImage, Point>;
        // Box around the items they are at the press: a group's frame grows
        // by its padding and border.
        box: Rect;
        // Boxes of the images on screen it snaps to.
        targets: Rect[];
        guides: Guide[];
        // Axis the move keeps to while Shift is held.
        axis: "x" | "y" | null;
        // Clicking an already selected image without dragging selects only
        // the selected item it is in; the drag keeps the whole selection so
        // it can move. "empty" when the press was on empty space in the
        // selection's frame: a click there clears it.
        collapseTo: BoardImage | "empty" | null;
        // Shift + click on a selected image deselects the selected item it
        // is in on release, so Shift + drag can still move the selection.
        deselect: BoardImage | null;
        // Ctrl (⌘) at the press: `collapseTo` takes the image itself, and
        // `deselect` swaps a selected group the image is in for the image.
        deep: boolean;
      }
    | {
        type: "marquee";
        // Screen points of the press, for the drag threshold, and of the
        // pointer, relative to the host.
        from: Point;
        to: Point;
        // World point of the press, which stays put as the view pans.
        start: Point;
        moved: boolean;
        // Items kept under the marquee (Shift + drag); empty otherwise.
        base: string[];
        // `ItemPicker.context` at the press, before it cleared the
        // selection.
        context: ReadonlySet<string>;
      }
    | null = null;
  // Image under the pointer while nothing is pressed.
  let hovered: BoardImage | null = null;
  // Image just deselected by Shift + click: not outlined on hover until the
  // pointer leaves it, like Figma.
  let hoverMuted: BoardImage | null = null;
  // Pointer on the host while nothing is pressed, in screen space, to hit
  // test again when images or the view change under a still pointer.
  let hoverPoint: Point | null = null;
  // The hovered row in the layers panel, outlined like `hovered`.
  let panelHovered: Outline | null = null;
  // Shift at the latest move, for the auto-pan to move again with it.
  let shiftKey = false;
  // Ctrl (⌘) held, for the hover to show what a click would pick.
  let deepKey = false;

  const toScreen = (e: PointerEvent) => {
    const rect = host.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const toWorld = (p: Point) => ({
    x: (p.x - world.x) / world.scale.x,
    y: (p.y - world.y) / world.scale.y,
  });

  // Capture: pan stops the bubbling event while Space is held, and the hover
  // needs the pointer's position when Space is released.
  host.addEventListener(
    "pointermove",
    (e) => {
      hoverPoint = e.buttons ? null : toScreen(e);
      deepKey = isDeepKey(e);
    },
    { capture: true, signal },
  );

  // Selected images a drag moves: not those in layout groups.
  const movable = () =>
    [...selected].filter(
      (image) => !items.isLaidOut(items.selectedItemOf(image)),
    );

  // Registered after setupPanZoom and setupTransform, which claim this event
  // when they handle it.
  host.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || isClaimed(e)) return;
      const point = toScreen(e);
      const start = toWorld(point);
      const hit = isCovered(start) ? null : hitTest(images, start);
      host.setPointerCapture(e.pointerId);

      // Empty space inside the frame around several selected images, or a
      // group's, drags them too, as in Figma; a click there clears the
      // selection.
      const inSelection = !hit && !e.shiftKey && inFrame(start);
      if (hit || inSelection) {
        const deep = isDeepKey(e);
        let collapseTo: BoardImage | "empty" | null = null;
        let deselect: BoardImage | null = null;
        if (!hit) collapseTo = "empty";
        else if (selected.has(hit)) {
          if (e.shiftKey) deselect = hit;
          else collapseTo = hit;
        } else {
          const item = deep ? hit.id : items.itemAt(hit, items.context());
          items.select(e.shiftKey ? [...items.selectedItems(), item] : [item]);
        }
        const moving = movable();
        drag = {
          type: "move",
          from: point,
          start,
          to: point,
          moved: false,
          origins: originsOf(moving),
          box: itemsBox(
            [...items.selectedItems()].filter((id) => !items.isLaidOut(id)),
            images,
            groups,
          ),
          targets: snapTargets(images, groups, selected, world, {
            width: host.clientWidth,
            height: host.clientHeight,
          }),
          guides: [],
          axis: null,
          collapseTo,
          deselect,
          deep,
        };
        return;
      }

      const context = items.context();
      const base = e.shiftKey ? [...items.selectedItems()] : [];
      if (!e.shiftKey) selected.clear();
      onSelect();
      drag = {
        type: "marquee",
        from: point,
        to: point,
        start,
        moved: false,
        base,
        context,
      };
    },
    { signal },
  );

  host.addEventListener(
    "pointermove",
    (e) => {
      if (!drag) {
        updateHover();
        return;
      }
      const point = toScreen(e);
      if (!drag.moved) {
        const distance = Math.hypot(
          point.x - drag.from.x,
          point.y - drag.from.y,
        );
        if (distance < DRAG_THRESHOLD) return;
        drag.moved = true;
        // Alt when the drag starts, as in Figma.
        if (drag.type === "move" && e.altKey && drag.origins.size) {
          duplicate();
          drag.origins = originsOf(movable());
          // The originals can now be snapped to.
          drag.targets = snapTargets(images, groups, selected, world, {
            width: host.clientWidth,
            height: host.clientHeight,
          });
        }
      }

      drag.to = point;
      if (drag.type === "move") {
        if (!drag.origins.size) return;
        applyMove(e);
        autoPan.follow(point, () => {
          if (drag?.type !== "move") return;
          // Images that came on screen can be snapped to.
          drag.targets = snapTargets(images, groups, selected, world, {
            width: host.clientWidth,
            height: host.clientHeight,
          });
          applyMove({ shiftKey });
        });
        return;
      }
      applyMarquee();
      autoPan.follow(point, applyMarquee);
    },
    { signal },
  );

  // Selects the item of every image the marquee touches, and those it
  // started with.
  const applyMarquee = () => {
    if (drag?.type !== "marquee") return;
    const { context } = drag;
    const area = boundsOf([drag.start, toWorld(drag.to)]);
    const touched = images
      .filter((image) => intersects(image.bounds(), area))
      .map((image) => items.itemAt(image, context));
    items.select([...drag.base, ...touched]);
  };

  // Takes the event for its Shift key.
  const applyMove = (e: { shiftKey: boolean }) => {
    if (drag?.type !== "move" || !drag.moved || !drag.origins.size) return;
    shiftKey = e.shiftKey;
    const now = toWorld(drag.to);
    let dx = now.x - drag.start.x;
    let dy = now.y - drag.start.y;
    const travel = { x: Math.abs(dx), y: Math.abs(dy) };
    if (!e.shiftKey) {
      drag.axis = null;
    } else if (!drag.axis) {
      drag.axis = travel.x > travel.y ? "x" : "y";
    } else {
      const other = drag.axis === "x" ? "y" : "x";
      if (travel[other] > travel[drag.axis] * AXIS_SWITCH) drag.axis = other;
    }
    if (drag.axis === "y") dx = 0;
    if (drag.axis === "x") dy = 0;
    const { left, top, right, bottom } = drag.box;
    const movedBy = (dx: number, dy: number) => ({
      left: left + dx,
      top: top + dy,
      right: right + dx,
      bottom: bottom + dy,
    });
    const size = gridSnap();
    const shift = size
      ? snapBox(movedBy(dx, dy), size)
      : snapBoxToItems(movedBy(dx, dy), drag.targets, snapThreshold(world));
    // A locked axis stays put.
    if (drag.axis !== "y") dx += shift.x;
    if (drag.axis !== "x") dy += shift.y;
    drag.guides = alignmentGuides(movedBy(dx, dy), drag.targets);
    for (const [image, origin] of drag.origins) {
      image.x = origin.x + dx;
      image.y = origin.y + dy;
    }
  };

  const endDrag = () => {
    autoPan.stop();
    if (drag?.type === "move" && !drag.moved) {
      if (drag.collapseTo === "empty") {
        selected.clear();
        onSelect();
      } else if (drag.collapseTo) {
        items.select([
          drag.deep
            ? drag.collapseTo.id
            : items.selectedItemOf(drag.collapseTo),
        ]);
      }
      if (drag.deselect) {
        const item = items.selectedItemOf(drag.deselect);
        const others = [...items.selectedItems()].filter((id) => id !== item);
        // With Ctrl (⌘), an image selected through a group takes that
        // group's place, as a Ctrl + click on its row in the layers panel.
        items.select(
          drag.deep && item !== drag.deselect.id
            ? [...others, drag.deselect.id]
            : others,
        );
        hoverMuted = drag.deselect;
        // A click without moving fires no pointermove to clear it.
        hovered = null;
      }
    }
    const moved = drag?.type === "move" && drag.moved && drag.origins.size > 0;
    drag = null;
    if (moved) commit();
  };
  host.addEventListener("pointerup", endDrag, { signal });
  host.addEventListener("pointercancel", endDrag, { signal });
  host.addEventListener(
    "pointerleave",
    () => {
      hoverPoint = null;
      hovered = null;
    },
    { signal },
  );

  // Registered after setupPanZoom, so the view has already moved.
  host.addEventListener("wheel", () => updateHover(), { signal });

  // Call after images or the view change under a still pointer, so the hover
  // follows the topmost image under it.
  const updateHover = () => {
    // A handle counts as part of the selection, like Figma, even where it
    // reaches over another image.
    const point =
      hoverPoint && !isOverHandle(hoverPoint) ? toWorld(hoverPoint) : null;
    const hit = point && !isCovered(point) ? hitTest(images, point) : null;
    if (hit !== hoverMuted) hoverMuted = null;
    hovered = hit === hoverMuted ? null : hit;
  };

  window.addEventListener(
    "keydown",
    (e) => {
      // Not when the Escape closed a menu, popover or dialog, which cancels
      // it, nor a text field's, which leaves it.
      if (e.key === "Escape" && !e.defaultPrevented && !isTextField(e.target)) {
        selected.clear();
        onSelect();
        // Its handles are gone, so the image under them can be hovered.
        updateHover();
      }
      if (e.key === "Shift") applyMove(e);
      deepKey = isDeepKey(e);
    },
    { signal },
  );
  // Releasing Shift mid-drag updates the move without waiting for a
  // pointer move.
  window.addEventListener(
    "keyup",
    (e) => {
      if (e.key === "Shift") applyMove(e);
      deepKey = isDeepKey(e);
      // After setupPanZoom's keyup has released Space.
      if (e.code === "Space") updateHover();
    },
    { signal },
  );

  // As a right-click in Figma: an unselected image under the client point
  // becomes the only selection, a selected one keeps the selection, and
  // empty space clears it, unless it is inside the frame around several
  // selected images. Returns whether the menu is for the selection.
  const selectAt = (client: Point) => {
    const rect = host.getBoundingClientRect();
    const point = toWorld({ x: client.x - rect.left, y: client.y - rect.top });
    const hit = isCovered(point) ? null : hitTest(images, point);
    if (!hit) {
      if (inFrame(point)) return true;
      selected.clear();
      onSelect();
    } else if (!selected.has(hit)) {
      items.select([items.itemAt(hit, items.context())]);
    }
    updateHover();
    return hit !== null;
  };
  // Whether the world point is inside the axis-aligned frame setupTransform
  // draws around several selected images or a group.
  const inFrame = (point: Point) => {
    if (!selected.size || items.isSingleLeaf()) return false;
    const box = itemsBox(items.selectedItems(), images, groups);
    return (
      point.x >= box.left &&
      point.x <= box.right &&
      point.y >= box.top &&
      point.y <= box.bottom
    );
  };

  const toScreenPoint = (p: Point) => ({
    x: world.x + p.x * world.scale.x,
    y: world.y + p.y * world.scale.y,
  });

  // Outline of what a click on the hovered image would select: the item it
  // picks, or with Ctrl (⌘) the image itself. Null when that is selected
  // already: without Ctrl (⌘) a selected image keeps the selected item it
  // is in; with it, only an image selected as an item itself does.
  const boardHover = (image: BoardImage) => {
    if (deepKey) {
      return selected.has(image) && items.selectedItemOf(image) === image.id
        ? null
        : items.outlineOf(image.id);
    }
    return selected.has(image)
      ? null
      : items.outlineOf(items.itemAt(image, items.context()));
  };

  // Draws the outlines, guides and marquee into `overlay`, in screen space. Call it
  // every frame, since pan and zoom move them on screen.
  const draw = () => {
    // Several selected, or a group: setupTransform's one frame around them
    // stands for them all; outlining each would pile up where they overlap.
    if (items.isSingleLeaf()) {
      const [image] = selected;
      overlay
        .poly(image.corners().map(toScreenPoint))
        .stroke({ width: 1, color: SELECTION_COLOR });
    }

    // The pointer is on the board or on the panel, never both. Images may
    // have been deleted since they were hovered.
    const hover = hovered ? boardHover(hovered) : panelHovered;
    const shown = hover?.images.filter((image) => images.includes(image));
    if (
      hover &&
      shown?.length &&
      !drag &&
      !isSpaceDown() &&
      // A row of the panel may be selected already; `boardHover` leaves
      // those out itself.
      (hovered || !shown.every((image) => selected.has(image)))
    ) {
      if (hover.box) {
        // Gone since, as when ungrouped: the box around its images.
        const frame =
          groupFrames(shown, groups).get(hover.id) ??
          boundsOf(shown.flatMap((image) => image.corners()));
        const box = boundsOf(rectCorners(frame).map(toScreenPoint));
        overlay
          .rect(box.left, box.top, box.right - box.left, box.bottom - box.top)
          .stroke({ width: 2, color: SELECTION_COLOR });
      } else {
        overlay
          .poly(shown[0].corners().map(toScreenPoint))
          .stroke({ width: 2, color: SELECTION_COLOR });
      }
    }

    if (drag?.type === "move" && drag.moved) {
      drawGuides(overlay, drag.guides, world);
    }

    if (drag?.type === "marquee" && drag.moved) {
      const { left, top, right, bottom } = boundsOf([
        toScreenPoint(drag.start),
        drag.to,
      ]);
      overlay
        .rect(left, top, right - left, bottom - top)
        .fill({ color: SELECTION_COLOR, alpha: 0.1 })
        .stroke({ width: 1, color: SELECTION_COLOR });
    }
  };
  const setPanelHover = (hover: Outline | null) => (panelHovered = hover);
  return { draw, updateHover, selectAt, setPanelHover };
}

// Position of each image.
function originsOf(images: Iterable<BoardImage>) {
  return new Map([...images].map((i) => [i, { x: i.x, y: i.y }]));
}

// Topmost image under the world point; later images draw on top.
export function hitTest(images: BoardImage[], point: Point) {
  for (let i = images.length - 1; i >= 0; i--) {
    if (images[i].contains(point.x, point.y)) return images[i];
  }
  return null;
}
