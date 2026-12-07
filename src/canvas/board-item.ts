import { Container } from "pixi.js";

import {
  boundsOf,
  CORNER_SEGMENTS,
  inRoundedRect,
  roundedOutline,
  type Point,
  type RoundedRect,
} from "./geometry";

export type Radii = [number, number, number, number];

// Kinds of board item, as named to the user. Videos are BoardImages with a
// video asset. Animated images (GIF, animated WebP/APNG) are images, as in
// PureRef.
export type ItemType = "image" | "video" | "text";

// What every board item has: a frame placed on the board, which selection,
// transform, snapping, groups and layout work with. Subclasses draw into
// `view`.
export abstract class BoardItem {
  // From the board's saved data; new for new items and clones.
  readonly id: string;
  abstract readonly type: ItemType;
  // What the board draws.
  readonly view = new Container();

  // Transform of the frame, in world coordinates. Applied to the view by
  // the subclass. Local units are the frame's own, before this scale.
  // Center of the frame.
  x = 0;
  y = 0;
  // Scale, per axis (stretching makes them differ). Negative mirrors the
  // frame along that axis.
  sx = 1;
  sy = 1;
  // Radians, clockwise.
  rotation = 0;
  // Frame size, in local units.
  frame: { width: number; height: number };
  // Corner radius of the frame, in board px, so corners stay round when the
  // frame stretches. Per frame corner, clockwise from top-left. May exceed
  // what fits; see `cornerRadii`.
  radii: Radii = [0, 0, 0, 0];
  // Draws the item in black and white, to check values.
  grayscale = false;
  // 0 to 1. Even at 0 the item is still hovered and selected by its frame.
  opacity = 1;
  // Opacity of the groups it is in that it applies itself, where no
  // container fades the group as a whole (see group-layers.ts).
  groupOpacity = 1;
  // Rounded boxes, in board px, the groups it is in cut it to (see clipOf
  // in groups.ts); set with `groupOpacity`.
  groupClips: RoundedRect[] = [];
  // Shown in the layers panel; empty shows the type instead.
  name: string;
  // Group it is in (see groups.ts); null at the board's root.
  parentId: string | null = null;

  constructor(
    frame: { width: number; height: number },
    name: string,
    id: string,
  ) {
    this.id = id;
    this.frame = frame;
    this.name = name;
  }

  // New item like this one, with a new id, off the board.
  abstract clone(): BoardItem;
  // Undoes every change since the item was added, keeping its center.
  abstract reset(): void;
  // Loads what the item needs to draw.
  abstract init(): Promise<void>;
  abstract destroy(): void;
  // Whether something is still loading; it shows on the next render.
  abstract get isLoading(): boolean;

  // Whether the item stands in for an asset loading or missing from storage
  // (see BoardImage.pending).
  get isPending() {
    return false;
  }

  // Folds a scale set on `sx` and `sy` into the frame, for items that keep
  // no scale (text keeps the size of its letters). Run after anything that
  // scales items, and before each commit.
  settle() {}

  // Copies the transform, frame, corners, black and white, opacity and
  // group onto `copy`, a clone.
  protected copyTo(copy: BoardItem) {
    copy.parentId = this.parentId;
    copy.x = this.x;
    copy.y = this.y;
    copy.sx = this.sx;
    copy.sy = this.sy;
    copy.rotation = this.rotation;
    copy.frame = { ...this.frame };
    copy.radii = [...this.radii];
    copy.grayscale = this.grayscale;
    copy.opacity = this.opacity;
  }

  // Board size of the frame, positive even when flipped.
  get width() {
    return this.frame.width * Math.abs(this.sx);
  }
  get height() {
    return this.frame.height * Math.abs(this.sy);
  }

  // Local point to world.
  toWorld(p: Point): Point {
    const lx = p.x * this.sx;
    const ly = p.y * this.sy;
    const cos = Math.cos(this.rotation);
    const sin = Math.sin(this.rotation);
    return {
      x: this.x + lx * cos - ly * sin,
      y: this.y + lx * sin + ly * cos,
    };
  }

  // World point to local.
  toLocal(p: Point): Point {
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const cos = Math.cos(this.rotation);
    const sin = Math.sin(this.rotation);
    return {
      x: (dx * cos + dy * sin) / this.sx,
      y: (-dx * sin + dy * cos) / this.sy,
    };
  }

  // Frame corners in local units, clockwise from top-left.
  frameCorners(): Point[] {
    const hw = this.frame.width / 2;
    const hh = this.frame.height / 2;
    return [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];
  }

  // Corner radii as drawn, in board px, per frame corner. Where two on one
  // side don't fit, all shrink by the same factor, like CSS.
  cornerRadii(): Radii {
    const { width, height, radii } = this;
    const [a, b, c, d] = radii;
    const k = Math.min(
      1,
      width / (a + b),
      height / (b + c),
      width / (c + d),
      height / (d + a),
    );
    return radii.map((r) => r * k) as Radii;
  }

  // Frame outline in local units, clockwise from top-left, with the corners
  // rounded.
  protected roundedFrame(): Point[] {
    const radii = this.cornerRadii();
    return this.frameCorners().flatMap((corner, i) => {
      const r = radii[i];
      if (!r) return [corner];
      // Round in board px, so elliptical in local units when stretched.
      const rx = r / Math.abs(this.sx);
      const ry = r / Math.abs(this.sy);
      const cx = corner.x - Math.sign(corner.x) * rx;
      const cy = corner.y - Math.sign(corner.y) * ry;
      // Corner 0 starts on the left side (π); each next one a quarter on.
      const start = Math.PI * (1 + i / 2);
      return Array.from({ length: CORNER_SEGMENTS + 1 }, (_, s) => {
        const a = start + ((s / CORNER_SEGMENTS) * Math.PI) / 2;
        return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
      });
    });
  }

  // Outline of `clip` (board px) in local units, clockwise from its
  // top-left, so elliptical where the item is stretched.
  protected localOutline(clip: RoundedRect): Point[] {
    const points = roundedOutline(clip).map((p) => this.toLocal(p));
    // A flip turns it counterclockwise.
    return this.sx * this.sy < 0 ? points.reverse() : points;
  }

  // Frame corners in world coordinates, clockwise from top-left.
  corners(): Point[] {
    return this.frameCorners().map((p) => this.toWorld(p));
  }

  // Frame outline in world coordinates, clockwise from top-left, with the
  // corners rounded.
  outline(): Point[] {
    return this.roundedFrame().map((p) => this.toWorld(p));
  }

  // Axis-aligned box around the frame, in world coordinates.
  bounds() {
    return boundsOf(this.corners());
  }

  // Whether the world point (x, y) is inside the frame, and not where its
  // groups cut it off (see `groupClips`).
  contains(x: number, y: number) {
    const p = this.toLocal({ x, y });
    return (
      Math.abs(p.x) <= this.frame.width / 2 &&
      Math.abs(p.y) <= this.frame.height / 2 &&
      this.groupClips.every((clip) => inRoundedRect(clip, { x, y }))
    );
  }
}
