import type { Graphics } from "pixi.js";

import type { Point } from "./geometry";

// Dashes of a dashed outline, and the gaps between them, in screen px.
const DASH = 4;
const DASH_GAP = 3;

// Adds a dashed outline through the screen points `corners` to `g`, for
// the caller to stroke. Dashes restart at each corner.
export function dashedOutline(g: Graphics, corners: Point[]) {
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    for (let t = 0; t < length; t += DASH + DASH_GAP) {
      const u = t / length;
      const v = Math.min(t + DASH, length) / length;
      g.moveTo(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u).lineTo(
        a.x + (b.x - a.x) * v,
        a.y + (b.y - a.y) * v,
      );
    }
  }
}
