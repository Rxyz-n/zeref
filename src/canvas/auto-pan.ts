import type { Container } from "pixi.js";

import type { Point } from "./geometry";

// Screen px from the host's edge where a drag starts panning the view.
const EDGE_ZONE = 40;
// Pan speed, in screen px per ms, with the pointer at the edge; it grows
// with depth into the zone and past the edge, up to 3 times that.
const EDGE_SPEED = 0.5;

export type AutoPan = ReturnType<typeof setupAutoPan>;

// Pans the view each frame while a drag holds the pointer near or past the
// host's edge, like Figma. Stops once the pointer is back inside, until the
// next `follow`.
export function setupAutoPan(
  host: HTMLElement,
  world: Container,
  // Renders a frame; the pan runs between pointer events.
  requestRender: () => void,
  signal: AbortSignal,
) {
  let frame = 0;
  // When the last frame ran.
  let time = 0;
  // Dragged pointer, in screen space relative to the host.
  let point: Point = { x: 0, y: 0 };
  let onPan = () => {};

  const step = (now: number) => {
    frame = 0;
    const vx = edgeSpeed(point.x, host.clientWidth);
    const vy = edgeSpeed(point.y, host.clientHeight);
    if (!vx && !vy) return;
    // Capped so a stalled frame doesn't jump the view.
    const dt = Math.min(now - time, 50);
    time = now;
    world.x -= vx * dt;
    world.y -= vy * dt;
    onPan();
    requestRender();
    frame = requestAnimationFrame(step);
  };

  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
  signal.addEventListener("abort", stop);

  return {
    // Call on each pointer move of a drag, with the pointer in screen space.
    // `pan` runs after each pan step to apply the drag again, as the same
    // screen point now lies elsewhere on the board.
    follow: (screen: Point, pan: () => void) => {
      point = screen;
      onPan = pan;
      if (frame) return;
      time = performance.now();
      frame = requestAnimationFrame(step);
    },
    // Call when the drag ends.
    stop,
  };
}

// Signed pan speed along one axis, in screen px per ms, for a pointer at
// `p` on a host `size` px long: toward the nearer edge once within
// EDGE_ZONE of it, 0 otherwise.
function edgeSpeed(p: number, size: number) {
  const depth = Math.max(EDGE_ZONE - p, p - (size - EDGE_ZONE), 0);
  const speed = Math.min(depth / EDGE_ZONE, 3) * EDGE_SPEED;
  return p < size / 2 ? -speed : speed;
}
