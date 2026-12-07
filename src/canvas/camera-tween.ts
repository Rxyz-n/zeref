import type { Container } from "pixi.js";

import { cameraOf, setCamera, type Camera } from "./viewport";

// Long enough to show where the view went, short enough to not hold up the
// next action.
const DURATION = 300;

// Moves the view to a camera over DURATION ms. The zoom changes at an even
// rate (log scale) around the screen point both cameras share, so every
// item moves straight in or out from it, as with a zoom around the pointer.
// Driven by the render loop: call `step` before each frame is drawn.
export function createCameraTween(world: Container) {
  let tween: {
    start: number;
    from: Camera;
    to: Camera;
  } | null = null;

  return {
    // Starts from the current view, so a new one picks up mid-move.
    start: (to: Camera) => {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        tween = null;
        setCamera(world, to);
        return;
      }
      tween = { start: performance.now(), from: cameraOf(world), to };
    },
    // Whether a move is in progress; false again on the frame it lands.
    running: () => tween !== null,
    // Where the move in progress ends, or null with none.
    target: () => tween?.to ?? null,
    // Leaves the view where it is; call before any other view change.
    stop: () => {
      tween = null;
    },
    // Moves the view to where it is at `now`. Returns whether it moved, so
    // the caller renders again until a frame after it lands.
    step: (now: number) => {
      if (!tween) return false;
      const { from, to } = tween;
      const t = (now - tween.start) / DURATION;
      if (t >= 1) {
        // Lands exactly, free of rounding.
        setCamera(world, to);
        tween = null;
        return true;
      }
      // easeOutQuint: moves at once, settles gently.
      const e = 1 - (1 - t) ** 5;
      const zoom = from.zoom * (to.zoom / from.zoom) ** e;
      // Without a zoom change there is no shared point: pan straight.
      const pan = Math.abs(to.zoom / from.zoom - 1) < 1e-6;
      const along = (a: number, b: number) => {
        if (pan) return a + (b - a) * e;
        // The screen coordinate that stays put: a world point there maps to
        // it with both cameras.
        const fixed = (to.zoom * a - from.zoom * b) / (to.zoom - from.zoom);
        return fixed - (fixed - a) * (zoom / from.zoom);
      };
      setCamera(world, {
        zoom,
        x: along(from.x, to.x),
        y: along(from.y, to.y),
      });
      return true;
    },
  };
}
