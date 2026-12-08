import type { Container } from "pixi.js";

import type { BoardContext } from "./board-context";
import { setupPanZoom } from "./pan-zoom";
import {
  cameraOf,
  setCamera,
  zoomCamera,
  zoomOf,
  type Camera,
} from "./viewport";

// Moves the board's view into another element, such as the body of the Mini
// window (Document Picture-in-Picture), and back to the host. There the board
// only views: a drag pans, the wheel zooms, and the edits stay on the host's
// listeners, so they don't reach it. The selection's overlay is hidden.
export function setupMini(
  ctx: BoardContext,
  overlay: Container,
  stopCamera: () => void,
  // Renders with this window's animation frames: the host's stop while its
  // tab is hidden, while the Mini window still shows.
  setFrameWindow: (win: Window) => void,
) {
  const { app, host, world, itemTween, requestRender } = ctx;
  let mini: {
    listeners: AbortController;
    // The host's view on entering, and the Mini window's right after:
    // unmoved, leaving brings the first back as it was.
    hostCamera: Camera;
    entered: Camera;
  } | null = null;

  // Keeps what was on screen on screen: the same center, zoomed to fit in
  // the new size.
  const keepView = (from: { width: number; height: number }) => {
    const { width, height } = app.screen;
    world.x += (width - from.width) / 2;
    world.y += (height - from.height) / 2;
    const scale = Math.min(width / from.width, height / from.height);
    setCamera(
      world,
      zoomCamera(world, width / 2, height / 2, zoomOf(world) * scale),
    );
  };

  // Shows the board in `target`, or back in the host with null.
  return (target: HTMLElement | null) => {
    if (ctx.signal.aborted || (target === null) === (mini === null)) return;
    stopCamera();
    itemTween.finish();
    const from = { width: app.screen.width, height: app.screen.height };
    const el = target ?? host;
    const win = el.ownerDocument.defaultView!;
    el.appendChild(app.canvas);
    // Sized at once: Pixi's own resize waits for an animation frame of the
    // host's window, and listens to its resizes only.
    app.resizeTo = el;
    setFrameWindow(win);
    overlay.visible = !target;
    if (target) {
      const listeners = new AbortController();
      const signal = AbortSignal.any([listeners.signal, ctx.signal]);
      setupPanZoom(el, world, signal, true);
      win.addEventListener(
        "resize",
        () => {
          app.resize();
          requestRender();
        },
        { signal },
      );
      // As on the host: a drag or the wheel takes over a camera move, and
      // input renders.
      for (const type of ["pointerdown", "wheel"]) {
        win.addEventListener(type, stopCamera, { capture: true, signal });
      }
      for (const type of [
        "pointerdown",
        "pointermove",
        "pointerup",
        "pointercancel",
        "pointerleave",
        "wheel",
        "keydown",
        "keyup",
      ]) {
        win.addEventListener(type, requestRender, { capture: true, signal });
      }
      const hostCamera = cameraOf(world);
      keepView(from);
      mini = { listeners, hostCamera, entered: cameraOf(world) };
    } else {
      mini!.listeners.abort();
      const { hostCamera, entered } = mini!;
      mini = null;
      const camera = cameraOf(world);
      if (
        camera.x === entered.x &&
        camera.y === entered.y &&
        camera.zoom === entered.zoom
      ) {
        setCamera(world, hostCamera);
      } else keepView(from);
    }
    requestRender();
  };
}
