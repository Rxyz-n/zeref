import type { Container } from "pixi.js";

import { BoardImage } from "./board-image";
import type { BoardItem } from "./board-item";
import { BoardText } from "./board-text";
import { intersects } from "./geometry";
import { VARIANT_SIDE, type Variant } from "./image-asset";
import { zoomOf } from "./viewport";

// Culling and LOD, run every frame; text is drawn again for the zoom. `holdLod` loads and frees no textures,
// for a camera or item move in progress: it would otherwise swap variants
// for zooms or sizes it only passes through, and each upload stalls a
// frame.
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
  const left =
    Math.min(
      -world.x / world.scale.x,
      (screen.width - world.x) / world.scale.x,
    ) - marginX;
  const top = -world.y / zoom - marginY;
  const area = {
    left,
    top,
    right: left + screen.width / zoom + marginX * 2,
    bottom: top + screen.height / zoom + marginY * 2,
  };

  for (const image of images) {
    if (image instanceof BoardText) {
      // Letters overflowing a fixed frame show past it.
      image.update(intersects(image.drawnBounds(), area), world.scale, holdLod);
      continue;
    }
    const onScreen = intersects(image.bounds(), area);
    if (!(image instanceof BoardImage)) continue;
    // Device pixels the uncropped image's long side covers on screen: the
    // textures hold the whole image, cropped or not.
    const { content } = image;
    const side = Math.max(
      image.asset.width * Math.abs(image.sx * content.sx),
      image.asset.height * Math.abs(image.sy * content.sy),
    );
    const screenSide = side * zoom * resolution;
    image.update(
      onScreen ? pickVariant(screenSide) : null,
      holdLod,
      world.scale,
    );
  }
}

// Smallest variant that still has enough pixels for the on-screen size.
function pickVariant(screenSide: number): Variant {
  if (screenSide <= VARIANT_SIDE.micro) return "micro";
  if (screenSide <= VARIANT_SIDE.thumb) return "thumb";
  return "display";
}
