import type { BoardImage } from "./board-image";
import { VARIANTS, type Variant } from "./image-asset";

// GPU memory the images' textures may take, in bytes (docs/DONE.md,
// "Ngân sách texture"). Browsers don't tell how much there is: less where
// touch is the only input, as on phones and tablets.
const TEXTURE_BUDGET =
  (matchMedia("(any-pointer: fine)").matches ? 512 : 256) * 1024 * 1024;

// Bytes of an RGBA texture, with a third more for its mipmaps.
export function textureBytes(width: number, height: number) {
  return (width * height * 16) / 3;
}

// An image in the area `updateImages` loads, and the variant it wants.
export interface Want {
  image: BoardImage;
  variant: Variant;
  // Inside the screen, not only its margin.
  onScreen: boolean;
  // Device pixels its long side covers on screen.
  screenSide: number;
}

// Lowers the variants `wants` ask for until they fit the budget along with
// every image's `micro` and the players' frames: first the images in the
// margin down to `micro`, then those smallest on screen, one step at a
// time, so the largest on screen stay sharpest.
export function fitBudget(images: BoardImage[], wants: Want[]) {
  // `micro` is counted for every image already.
  const cost = (image: BoardImage, variant: Variant) =>
    variant === "micro" ? 0 : image.variantBytes(variant);
  let total = 0;
  for (const image of images) {
    total += image.variantBytes("micro") + image.playerBytes;
  }
  for (const want of wants) total += cost(want.image, want.variant);
  const lower = (want: Want, variant: Variant) => {
    total -= cost(want.image, want.variant) - cost(want.image, variant);
    want.variant = variant;
  };

  for (const want of wants) {
    if (total <= TEXTURE_BUDGET) return;
    if (!want.onScreen) lower(want, "micro");
  }
  const onScreen = wants
    .filter((want) => want.onScreen)
    .sort((a, b) => a.screenSide - b.screenSide);
  for (let level = VARIANTS.length - 1; level > 0; level--) {
    for (const want of onScreen) {
      if (total <= TEXTURE_BUDGET) return;
      if (want.variant === VARIANTS[level]) lower(want, VARIANTS[level - 1]);
    }
  }
}

// Frees variants no image needs now, least recently wanted first, until the
// textures loaded fit the budget. Until then they stay, so panning or
// zooming back to an image needs no new upload.
export function evictTextures(images: BoardImage[]) {
  let total = 0;
  for (const image of images) total += image.loadedBytes;
  if (total <= TEXTURE_BUDGET) return;
  const spare = images
    .flatMap((image) => image.spareVariants())
    .sort((a, b) => a.wantedAt - b.wantedAt);
  for (const { image, variant, bytes } of spare) {
    if (total <= TEXTURE_BUDGET) return;
    image.release(variant);
    total -= bytes;
  }
}
