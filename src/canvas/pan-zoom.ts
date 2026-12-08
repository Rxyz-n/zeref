import type { Container } from "pixi.js";

import { isTextField } from "@/lib/dom";

import { claim } from "./claim";
import { ZOOM_STEP, zoomAt } from "./viewport";

// Wheel zooms around the pointer; Space + drag pans; Ctrl/Cmd + Space + drag
// zooms around the drag start (right/up zooms in, left/down zooms out), like Figma.
// With `dragPans` (the Mini window, which only views), a drag pans without
// Space. Keys are read in the host's own window.
export function setupPanZoom(
  host: HTMLElement,
  world: Container,
  signal: AbortSignal,
  dragPans = false,
) {
  const win = host.ownerDocument.defaultView!;
  let spaceDown = false;
  let modDown = false;
  let panFrom: { x: number; y: number } | null = null;
  // `x`/`y` is the last pointer position; the anchor (screen coords) stays
  // fixed.
  let zoomFrom: {
    x: number;
    y: number;
    anchorX: number;
    anchorY: number;
  } | null = null;

  // Set on the host: Pixi resets the canvas's own cursor to `inherit`.
  // Only when it changes, so other keys (e.g. Shift) keep the transform's
  // hover cursor.
  let cursor = "";
  const updateCursor = () => {
    const next =
      zoomFrom || (spaceDown && modDown && !panFrom)
        ? "zoom-in"
        : panFrom
          ? "grabbing"
          : spaceDown
            ? "grab"
            : "";
    if (next === cursor) return;
    cursor = next;
    host.style.cursor = next;
  };

  host.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      // Line-based deltas (Firefox) are about 16px per line.
      const dy =
        e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
      // Trackpad pinch arrives as ctrl + wheel with small deltas, so ctrl
      // (and cmd) use a faster rate. Capped at one button step, so a mouse
      // wheel notch (~100px) with ctrl/cmd held zooms like the buttons.
      const factor =
        e.ctrlKey || e.metaKey
          ? Math.min(ZOOM_STEP, Math.max(1 / ZOOM_STEP, Math.exp(-dy * 0.01)))
          : Math.exp(-dy * 0.0015);
      const rect = host.getBoundingClientRect();
      zoomAt(world, e.clientX - rect.left, e.clientY - rect.top, factor);
    },
    { passive: false, signal },
  );

  host.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || (!spaceDown && !dragPans)) return;
      // Keeps transform and selection (registered later) from handling it.
      claim(e);
      host.setPointerCapture(e.pointerId);
      if (spaceDown && (e.ctrlKey || e.metaKey)) {
        const rect = host.getBoundingClientRect();
        zoomFrom = {
          x: e.clientX,
          y: e.clientY,
          anchorX: e.clientX - rect.left,
          anchorY: e.clientY - rect.top,
        };
      } else {
        panFrom = { x: e.clientX, y: e.clientY };
      }
      updateCursor();
    },
    { signal },
  );

  host.addEventListener(
    "pointermove",
    (e) => {
      if (!spaceDown && !panFrom && !zoomFrom) return;
      // Pan mode: keeps transform hover cursors and drags from handling it.
      e.stopImmediatePropagation();
      if (zoomFrom) {
        const delta = e.clientX - zoomFrom.x - (e.clientY - zoomFrom.y);
        const factor = Math.exp(delta * 0.01);
        zoomAt(world, zoomFrom.anchorX, zoomFrom.anchorY, factor);
        zoomFrom.x = e.clientX;
        zoomFrom.y = e.clientY;
        return;
      }
      if (!panFrom) return;
      world.x += e.clientX - panFrom.x;
      world.y += e.clientY - panFrom.y;
      panFrom = { x: e.clientX, y: e.clientY };
    },
    { signal },
  );

  const endPan = () => {
    panFrom = null;
    zoomFrom = null;
    updateCursor();
  };
  host.addEventListener("pointerup", endPan, { signal });
  host.addEventListener("pointercancel", endPan, { signal });

  win.addEventListener(
    "keydown",
    (e) => {
      modDown = e.ctrlKey || e.metaKey;
      updateCursor();
      // Let text fields (e.g. the board name) type a space.
      if (e.code !== "Space" || isTextField(e.target)) return;
      e.preventDefault();
      spaceDown = true;
      updateCursor();
    },
    { signal },
  );
  const releaseSpace = () => {
    spaceDown = false;
    modDown = false;
    updateCursor();
  };
  win.addEventListener(
    "keyup",
    (e) => {
      modDown = e.ctrlKey || e.metaKey;
      updateCursor();
      if (e.code === "Space") releaseSpace();
    },
    { signal },
  );
  // Keyup is lost if the window loses focus while Space is held.
  win.addEventListener("blur", releaseSpace, { signal });

  return { isSpaceDown: () => spaceDown };
}
