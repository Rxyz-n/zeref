import type { Container, Graphics } from "pixi.js";

import type { GridConfig } from "@/lib/grid";

import type { Point, Rect } from "./geometry";
import { zoomOf } from "./viewport";

// Lines closer than this on screen (CSS px) are hidden, so zooming out
// doesn't turn the grid into a solid fill.
const MIN_LINE_GAP = 6;

// Redraws the grid lines into `g`, which sits in screen space under the
// world. Only lines inside the screen are drawn, always 1px thick.
export function drawGrid(
  g: Graphics,
  config: GridConfig,
  world: Container,
  screen: { width: number; height: number },
) {
  g.clear();
  if (!config.visible) return;
  // Lines sit at the same places on screen whether flipped or not.
  const gap = config.size * zoomOf(world);
  const { majorEvery, color, opacity } = config;

  // Minor lines first, so major lines draw over them where they cross.
  for (const major of [false, true]) {
    if (major && !majorEvery) continue;
    // Minor lines are every line that isn't a major one.
    const every = major ? majorEvery : 1;
    if (gap * every < MIN_LINE_GAP) continue;
    const skipEvery = major ? 0 : majorEvery;
    forEachLine(world.x, screen.width, gap * every, skipEvery, (x) =>
      g.moveTo(x, 0).lineTo(x, screen.height),
    );
    forEachLine(world.y, screen.height, gap * every, skipEvery, (y) =>
      g.moveTo(0, y).lineTo(screen.width, y),
    );
    g.stroke({
      width: 1,
      // Crisp 1 device pixel lines at any zoom and pixel ratio.
      pixelLine: true,
      color,
      alpha: major ? Math.min(1, opacity * 2) : opacity,
    });
  }
}

// Calls `draw` with the screen position of every line between 0 and
// `length`. Line i sits at `origin + i * gap`; lines where i is a multiple of
// `skipEvery` are skipped (0 = skip none).
function forEachLine(
  origin: number,
  length: number,
  gap: number,
  skipEvery: number,
  draw: (position: number) => void,
) {
  for (let i = Math.ceil(-origin / gap); origin + i * gap <= length; i++) {
    if (skipEvery && i % skipEvery === 0) continue;
    draw(origin + i * gap);
  }
}

// Grid spacing a drag snaps to, or 0 when grid snap is off.
export type GridSnap = () => number;

// Nearest grid line to `value`.
export function snapToGrid(value: number, size: number) {
  return Math.round(value / size) * size;
}

// Shift along one axis, toward `dir` (1 or -1), that puts the first of
// `values` (e.g. a box's left, center and right) to reach a grid line onto
// the next one. Values already on a line go on to the following line.
export function nextGridLine(values: number[], dir: 1 | -1, size: number) {
  // In cells: a value off a line by float error counts as on it.
  const EPSILON = 1e-6;
  const distances = values.map((v) => {
    const cells = v / size;
    const line =
      dir > 0
        ? Math.floor(cells + EPSILON) + 1
        : Math.ceil(cells - EPSILON) - 1;
    return Math.abs(line * size - v);
  });
  return Math.min(...distances) * dir;
}

// Shift that puts whichever of the box's left, center or right (and top,
// middle or bottom) is closest to a grid line onto it.
export function snapBox(box: Rect, size: number): Point {
  const shift = (values: number[]) =>
    values
      .map((v) => snapToGrid(v, size) - v)
      .reduce((best, d) => (Math.abs(d) < Math.abs(best) ? d : best));
  return {
    x: shift([box.left, (box.left + box.right) / 2, box.right]),
    y: shift([box.top, (box.top + box.bottom) / 2, box.bottom]),
  };
}
