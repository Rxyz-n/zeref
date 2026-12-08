export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// A rect with circular corners of `radius`.
export interface RoundedRect extends Rect {
  radius: number;
}

// Whether `p` is inside `rect`, its edge included.
export function inRoundedRect(rect: RoundedRect, p: Point) {
  const { left, top, right, bottom, radius: r } = rect;
  if (p.x < left || p.x > right || p.y < top || p.y > bottom) return false;
  // How far it is past the nearest corner's center, along each axis.
  const dx = Math.max(left + r - p.x, p.x - (right - r), 0);
  const dy = Math.max(top + r - p.y, p.y - (bottom - r), 0);
  return dx * dx + dy * dy <= r * r;
}

// Straight pieces per rounded corner. Keeps the polygon within Pixi's 100
// vertex limit for batched meshes: 4 corners × 17 points, plus up to 4 where
// the image's sides cut it.
export const CORNER_SEGMENTS = 16;

// Outline of `rect`, clockwise (y down) from the top of its left side:
// CORNER_SEGMENTS + 1 points per corner, even a square one, so the
// outlines of two rects line up point by point.
export function roundedOutline(rect: RoundedRect): Point[] {
  const { left, top, right, bottom, radius: r } = rect;
  const centers = [
    { x: left + r, y: top + r },
    { x: right - r, y: top + r },
    { x: right - r, y: bottom - r },
    { x: left + r, y: bottom - r },
  ];
  return centers.flatMap((c, i) => {
    // Corner 0 starts on the left side (π); each next one a quarter on.
    const start = Math.PI * (1 + i / 2);
    return Array.from({ length: CORNER_SEGMENTS + 1 }, (_, s) => {
      const a = start + ((s / CORNER_SEGMENTS) * Math.PI) / 2;
      return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
    });
  });
}

// Axis-aligned box around `points`.
export function boundsOf(points: Point[]): Rect {
  const rect = {
    left: Infinity,
    top: Infinity,
    right: -Infinity,
    bottom: -Infinity,
  };
  for (const p of points) {
    rect.left = Math.min(rect.left, p.x);
    rect.top = Math.min(rect.top, p.y);
    rect.right = Math.max(rect.right, p.x);
    rect.bottom = Math.max(rect.bottom, p.y);
  }
  return rect;
}

// Box around `rects`; infinite with none, as `boundsOf`.
export function boundsOfRects(rects: Iterable<Rect>): Rect {
  return boundsOf(
    [...rects].flatMap((r) => [
      { x: r.left, y: r.top },
      { x: r.right, y: r.bottom },
    ]),
  );
}

export function intersects(a: Rect, b: Rect) {
  return (
    a.left <= b.right &&
    a.right >= b.left &&
    a.top <= b.bottom &&
    a.bottom >= b.top
  );
}

// Corners of `rect`, clockwise from top-left.
export function rectCorners(rect: Rect): Point[] {
  return [
    { x: rect.left, y: rect.top },
    { x: rect.right, y: rect.top },
    { x: rect.right, y: rect.bottom },
    { x: rect.left, y: rect.bottom },
  ];
}

// Part of the convex polygon `points` on one side of the line axis = value:
// where it is below `value` when `below`, else above.
export function clipPolygon(
  points: Point[],
  axis: "x" | "y",
  value: number,
  below: boolean,
): Point[] {
  const inside = (p: Point) => (below ? p[axis] <= value : p[axis] >= value);
  const result: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (inside(a)) result.push(a);
    if (inside(a) !== inside(b)) {
      const t = (value - a[axis]) / (b[axis] - a[axis]);
      result.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return result;
}

// Part of the convex polygon `points` inside the convex polygon `clip`,
// whose points go clockwise (y down).
export function clipToConvex(points: Point[], clip: Point[]): Point[] {
  let result = points;
  for (let i = 0; i < clip.length && result.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    // Positive inside: clockwise means the inside is to the right.
    const side = (p: Point) =>
      (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const next: Point[] = [];
    for (let j = 0; j < result.length; j++) {
      const p = result[j];
      const q = result[(j + 1) % result.length];
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) next.push(p);
      if (sp >= 0 !== sq >= 0) {
        const t = sp / (sp - sq);
        next.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      }
    }
    result = next;
  }
  return result;
}

// Part of the convex polygon `points` inside `rect`.
export function clipToRect(points: Point[], rect: Rect): Point[] {
  let result = clipPolygon(points, "x", rect.left, false);
  result = clipPolygon(result, "x", rect.right, true);
  result = clipPolygon(result, "y", rect.top, false);
  return clipPolygon(result, "y", rect.bottom, true);
}

// `p` turned by `angle` radians around the origin.
export function rotate(p: Point, angle: number) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
}

// Radians in (-π, π].
export function wrapAngle(radians: number) {
  const a = radians % (2 * Math.PI);
  if (a > Math.PI) return a - 2 * Math.PI;
  if (a <= -Math.PI) return a + 2 * Math.PI;
  return a;
}

// Distance from `p` to the segment from `a` to `b`.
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

// Triangle fans over n vertices, by n.
const fans = new Map<number, Uint32Array>();
export function fanIndices(n: number) {
  let indices = fans.get(n);
  if (!indices) {
    indices = new Uint32Array(
      Array.from({ length: n - 2 }, (_, i) => [0, i + 1, i + 2]).flat(),
    );
    fans.set(n, indices);
  }
  return indices;
}
