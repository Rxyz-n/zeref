import type { BoardImage } from "./board-image";
import { boundsOf, type Rect } from "./geometry";

// An item that moves and scales as a whole: an image, or a group with the
// images in it at any depth.
export interface Block {
  images: BoardImage[];
  // A group's frame (see groupFrames); null for an image.
  frame: Rect | null;
  // For a group: how far its frame reaches past each image, above and
  // below, by the padding and border of the groups from the image's up to
  // this one.
  insets?: number[];
}

// Axis-aligned box around what the images draw.
export function blockBounds(images: BoardImage[]) {
  return boundsOf(
    images.flatMap((image) => {
      const { left, top, right, bottom } = image.bounds();
      return [
        { x: left, y: top },
        { x: right, y: bottom },
      ];
    }),
  );
}

// As in Figma: mirrors the items as a whole, left to right, across the
// vertical line through the center of their bounding box. Images swap sides
// and rotated ones turn the other way, so the box stays put.
export function flipItems(items: BoardImage[]) {
  const box = boundsOf(items.flatMap((item) => item.corners()));
  const centerX = (box.left + box.right) / 2;
  for (const image of items) {
    image.x = 2 * centerX - image.x;
    image.sx = -image.sx;
    image.rotation = -image.rotation;
  }
}

// Scales the items to the height of `items[to]`, or without `to` to their
// median height, each as a whole by its frame: a group keeps the layout
// inside. A group's padding and border stay, its nested groups' too, so
// its images scale to fill the rest of the height; one whose padding and
// border alone are too tall stays as it is. Each keeps its center, aspect
// ratio and flip.
export function matchHeights(items: Block[], to?: number) {
  const shapes = items.map(({ images, frame, insets }) => {
    if (!frame) {
      const [image] = images;
      return {
        images,
        height: image.height,
        spans: null,
        x: image.x,
        y: image.y,
      };
    }
    const box = blockBounds(images);
    const y = (box.top + box.bottom) / 2;
    return {
      images,
      height: frame.bottom - frame.top,
      // The images' tops and bottoms from their center, and their insets.
      spans: images.map((image, i) => {
        const { top, bottom } = image.bounds();
        return { top: top - y, bottom: bottom - y, inset: insets?.[i] ?? 0 };
      }),
      x: (box.left + box.right) / 2,
      y,
    };
  });
  // With an even count, the upper of the two middle heights.
  const heights = shapes.map((shape) => shape.height).sort((a, b) => a - b);
  const target =
    to === undefined
      ? heights[Math.floor(heights.length / 2)]
      : shapes[to].height;
  for (const shape of shapes) {
    const factor = shape.spans
      ? frameFactor(shape.spans, target)
      : target / shape.height;
    if (factor === null) continue;
    for (const image of shape.images) {
      image.x = shape.x + (image.x - shape.x) * factor;
      image.y = shape.y + (image.y - shape.y) * factor;
      image.sx *= factor;
      image.sy *= factor;
    }
  }
}

// Factor to scale a group's images by, about their center, for its frame
// to be `target` tall, from the images' tops and bottoms relative to that
// center and their insets (see `Block`); null when none is. The frame's
// height is convex and piecewise linear in the factor, so Newton's method
// from above the root walks down to it, exactly within a few steps.
function frameFactor(
  spans: { top: number; bottom: number; inset: number }[],
  target: number,
) {
  const heightAt = (factor: number) => {
    let top = Infinity;
    let bottom = -Infinity;
    for (const span of spans) {
      top = Math.min(top, span.top * factor - span.inset);
      bottom = Math.max(bottom, span.bottom * factor + span.inset);
    }
    return bottom - top;
  };
  // Just below `factor`, which is where the steps go.
  const slopeAt = (factor: number) =>
    (heightAt(factor) - heightAt(factor * (1 - 1e-6))) / (factor * 1e-6);
  let factor = 1;
  while (heightAt(factor) < target || slopeAt(factor) <= 0) factor *= 2;
  for (let step = 0; step < 50; step++) {
    const excess = heightAt(factor) - target;
    if (excess < target * 1e-9) break;
    const slope = slopeAt(factor);
    // The frame never gets this short.
    if (slope <= 0) return null;
    factor -= excess / slope;
    if (factor <= 0) return null;
  }
  return factor;
}
