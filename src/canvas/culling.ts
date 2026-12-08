import type { Container } from "pixi.js";

import { BoardImage } from "./board-image";
import type { BoardItem } from "./board-item";
import { BoardText } from "./board-text";
import { intersects } from "./geometry";
import { VARIANT_SIDE, type Variant } from "./image-asset";
import { evictTextures, fitBudget, type Want } from "./texture-budget";
import { zoomOf } from "./viewport";

// Culling, LOD and the texture budget, run every frame. `holdLod` loads and
// frees no textures, for a camera or item move in progress: it would
// otherwise swap variants for zooms or sizes it only passes through, and
// each upload stalls a frame.
export function updateImages(
  images: BoardItem[],
  world: Container,
  screen: { width: number; height: number },
  resolution: number,
  holdLod: boolean,
) {
  const zoom = zoomOf(world);
  // Visible area in world coordinates, grown by one screen on every side.
  // Images in that margin stay loaded and drawn, so their textures are
  // decoded and uploaded before they scroll in, and panning back and forth
  // doesn't keep freeing and reloading them (each reload stalls a frame).
  const marginX = screen.width / zoom;
  const marginY = screen.height / zoom;
  // The screen's left edge is the world's right edge while flipped.
  const left = Math.min(
    -world.x / world.scale.x,
    (screen.width - world.x) / world.scale.x,
  );
  const top = -world.y / zoom;
  const view = {
    left,
    top,
    right: left + screen.width / zoom,
    bottom: top + screen.height / zoom,
  };
  const area = {
    left: view.left - marginX,
    top: view.top - marginY,
    right: view.right + marginX,
    bottom: view.bottom + marginY,
  };

  const boardImages: BoardImage[] = [];
  const wants: Want[] = [];
  for (const image of images) {
    if (image instanceof BoardText) {
      // Letters overflowing a fixed frame show past it.
      image.update(intersects(image.drawnBounds(), area));
      continue;
    }
    if (!(image instanceof BoardImage)) continue;
    boardImages.push(image);
    const bounds = image.bounds();
    if (!intersects(bounds, area)) continue;
    // Device pixels the uncropped image's long side covers on screen: the
    // textures hold the whole image, cropped or not.
    const { content } = image;
    const side = Math.max(
      image.asset.width * Math.abs(image.sx * content.sx),
      image.asset.height * Math.abs(image.sy * content.sy),
    );
    const screenSide = side * zoom * resolution;
    wants.push({
      image,
      variant: pickVariant(screenSide),
      onScreen: intersects(bounds, view),
      screenSide,
    });
  }
  fitBudget(boardImages, wants);
  const wanted = new Map(wants.map((want) => [want.image, want.variant]));
  for (const image of boardImages) {
    image.update(wanted.get(image) ?? null, holdLod, world.scale);
  }
  if (!holdLod) evictTextures(boardImages);
}

// Smallest variant that still has enough pixels for the on-screen size.
function pickVariant(screenSide: number): Variant {
  if (screenSide <= VARIANT_SIDE.micro) return "micro";
  if (screenSide <= VARIANT_SIDE.thumb) return "thumb";
  if (screenSide <= VARIANT_SIDE.medium) return "medium";
  return "display";
}
