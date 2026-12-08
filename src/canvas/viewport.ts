import type { Container } from "pixi.js";

import type { Point, Rect } from "./geometry";

const MIN_ZOOM = 0.01;
const MAX_ZOOM = 16;
// Factor applied by one zoom in/out button press.
export const ZOOM_STEP = 1.25;

// Current zoom. Read from `scale.y`: `scale.x` is negative while the canvas
// is flipped.
export function zoomOf(world: Container) {
  return world.scale.y;
}

// A view of the board: the zoom (positive, the flip aside) and the world's
// position on screen.
export interface Camera {
  zoom: number;
  x: number;
  y: number;
}

// A world point on screen, in host coordinates, and back.
export function worldToScreen(world: Container, p: Point): Point {
  return { x: world.x + p.x * world.scale.x, y: world.y + p.y * world.scale.y };
}
export function screenToWorld(world: Container, p: Point): Point {
  return {
    x: (p.x - world.x) / world.scale.x,
    y: (p.y - world.y) / world.scale.y,
  };
}

export function cameraOf(world: Container): Camera {
  return { zoom: zoomOf(world), x: world.x, y: world.y };
}

export function setCamera(world: Container, { zoom, x, y }: Camera) {
  // Keeps the flip.
  world.scale.set(Math.sign(world.scale.x) * zoom, zoom);
  world.x = x;
  world.y = y;
}

// The camera that fits `box` on screen, or null when it is infinite, the
// box around no items.
export function fitCamera(
  world: Container,
  box: Rect,
  width: number,
  height: number,
): Camera | null {
  if (!Number.isFinite(box.left)) return null;
  const { left, top, right, bottom } = box;
  const bounds = { x: left, y: top, width: right - left, height: bottom - top };

  const padding = 40;
  const zoom = clampZoom(
    Math.min(
      (width - padding * 2) / bounds.width,
      (height - padding * 2) / bounds.height,
    ),
  );
  return {
    zoom,
    x:
      width / 2 -
      (bounds.x + bounds.width / 2) * Math.sign(world.scale.x) * zoom,
    y: height / 2 - (bounds.y + bounds.height / 2) * zoom,
  };
}

// Zooms by `factor`, keeping the world point under (x, y) fixed on screen.
export function zoomAt(world: Container, x: number, y: number, factor: number) {
  setCamera(world, zoomCamera(world, x, y, zoomOf(world) * factor));
}

// The camera at `zoom` (clamped) that keeps the world point under (x, y)
// fixed on screen, starting from the camera `from`.
export function zoomCamera(
  world: Container,
  x: number,
  y: number,
  zoom: number,
  from = cameraOf(world),
): Camera {
  zoom = clampZoom(zoom);
  const flip = Math.sign(world.scale.x);
  const worldX = (x - from.x) / (flip * from.zoom);
  const worldY = (y - from.y) / from.zoom;
  return {
    zoom,
    // Keeps the flip.
    x: x - worldX * flip * zoom,
    y: y - worldY * zoom,
  };
}

function clampZoom(zoom: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}
