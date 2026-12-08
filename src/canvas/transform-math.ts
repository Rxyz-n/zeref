import type { BoardItem } from "./board-item";
import type { TextResize } from "./board-text";
import { rotate, wrapAngle, type Point } from "./geometry";
import type { Axis } from "./snap";

// Smallest frame side one drag can leave, in board px. Past it the frame
// flips instead of vanishing.
const MIN_SIDE = 1;

// An item as it was when a drag started.
export interface Origin {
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

// Scales `image` from its `origin` by (kx, ky) along the frame's axes, which
// are turned by `rotation`, keeping the world point `anchor` fixed. Images
// turned against the frame can't take that exactly without skewing; they
// get the closest rotation and scale instead.
export function scaleImage(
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
export function snapScale(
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

// Unit vectors from corner `index` of `corners` (clockwise) along its two
// sides.
export function sideDirections(
  corners: Point[],
  index: number,
): [Point, Point] {
  const corner = corners[index];
  return [corners[(index + 1) % 4], corners[(index + 3) % 4]].map((p) => {
    const length = Math.hypot(p.x - corner.x, p.y - corner.y) || 1;
    return { x: (p.x - corner.x) / length, y: (p.y - corner.y) / length };
  }) as [Point, Point];
}

// How far `p` is in from `corner`, averaged over the two sides' directions
// `along`.
export function insetOf(p: Point, corner: Point, along: [Point, Point]) {
  const dx = p.x - corner.x;
  const dy = p.y - corner.y;
  return (
    (dx * along[0].x + dy * along[0].y + dx * along[1].x + dy * along[1].y) / 2
  );
}
