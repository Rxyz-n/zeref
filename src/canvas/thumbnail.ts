import type { BoardImage } from "./board-image";
import type { RoundedRect } from "./geometry";
import {
  ancestorsOf,
  boundsWithFrames,
  groupClips,
  groupFrames,
  groupOpacity,
  isStyled,
  styleShapes,
  type Groups,
} from "./groups";
import { VARIANT_SIDE } from "./image-asset";

// Long side of a board's thumbnail, in px.
const THUMB_SIDE = 400;
// zinc-900, the board's background.
const BACKGROUND = "#18181e";

// A WebP of every image, fitted into THUMB_SIDE, for the home page; null
// with no images. Drawn with Canvas 2D from the stored variants, so it
// needs no GPU state and works off screen. Reads the images at once: they
// may change or be destroyed while it decodes.
export async function renderThumbnail(images: BoardImage[], groups: Groups) {
  if (!images.length) return null;
  const box = boundsWithFrames(images, groups);
  const scale =
    THUMB_SIDE / Math.max(box.right - box.left, box.bottom - box.top);
  const frames = groupFrames(images, groups);
  // Groups whose background is drawn before an image.
  const placed = new Set<string>();
  const items = images.map((image) => {
    const { asset, content } = image;
    // Backgrounds and borders of the groups this is the lowest image of,
    // outermost first, faded on their own.
    const backs = [];
    for (const id of ancestorsOf(image.parentId, groups).reverse()) {
      const frame = frames.get(id);
      const { style, parentId } = groups.get(id)!;
      if (!frame || !isStyled(style) || placed.has(id)) continue;
      placed.add(id);
      backs.push({
        style,
        frame,
        opacity: groupOpacity(id, groups),
        clips: groupClips(parentId, groups, frames),
      });
    }
    // Px its long side covers on the thumbnail.
    const side =
      Math.max(
        asset.width * Math.abs(image.sx * content.sx),
        asset.height * Math.abs(image.sy * content.sy),
      ) * scale;
    const blobs = image.stillBlobs;
    return {
      backs,
      clips: groupClips(image.parentId, groups, frames),
      blob: side <= VARIANT_SIDE.micro ? blobs.micro : blobs.thumb,
      width: asset.width,
      height: asset.height,
      x: image.x,
      y: image.y,
      sx: image.sx,
      sy: image.sy,
      rotation: image.rotation,
      frame: { ...image.frame },
      content: { ...content },
      radii: image.cornerRadii(),
      grayscale: image.grayscale,
      // Faded on its own: close enough at this size.
      opacity: image.opacity * groupOpacity(image.parentId, groups),
    };
  });

  const canvas = new OffscreenCanvas(
    Math.max(1, Math.ceil((box.right - box.left) * scale)),
    Math.max(1, Math.ceil((box.bottom - box.top) * scale)),
  );
  const context = canvas.getContext("2d")!;
  context.fillStyle = BACKGROUND;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.scale(scale, scale);
  context.translate(-box.left, -box.top);
  // Cuts what is drawn next to `clips` (see groupClips), until a restore.
  const clipTo = (clips: RoundedRect[]) => {
    for (const clip of clips) {
      context.beginPath();
      context.roundRect(
        clip.left,
        clip.top,
        clip.right - clip.left,
        clip.bottom - clip.top,
        clip.radius,
      );
      context.clip();
    }
  };
  for (const item of items) {
    for (const { style, frame, opacity, clips } of item.backs) {
      context.save();
      clipTo(clips);
      const { radius, border } = styleShapes(style, frame);
      if (style.fillOpacity > 0) {
        context.globalAlpha = opacity * style.fillOpacity;
        context.fillStyle = style.fill;
        context.beginPath();
        context.roundRect(
          frame.left,
          frame.top,
          frame.right - frame.left,
          frame.bottom - frame.top,
          radius,
        );
        context.fill();
      }
      if (border) {
        context.globalAlpha = opacity;
        context.strokeStyle = style.stroke;
        context.lineWidth = border.line;
        context.beginPath();
        context.roundRect(
          border.left,
          border.top,
          border.width,
          border.height,
          border.radius,
        );
        context.stroke();
      }
      context.restore();
    }
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(item.blob);
    } catch {
      continue;
    }
    const { frame, content } = item;
    context.save();
    clipTo(item.clips);
    context.translate(item.x, item.y);
    context.rotate(item.rotation);
    context.scale(item.sx, item.sy);
    // Corner radii are board px, so elliptical in local units when
    // stretched.
    context.beginPath();
    context.roundRect(
      -frame.width / 2,
      -frame.height / 2,
      frame.width,
      frame.height,
      item.radii.map((r) => ({
        x: r / Math.abs(item.sx),
        y: r / Math.abs(item.sy),
      })),
    );
    context.clip();
    context.globalAlpha = item.opacity;
    context.filter = item.grayscale ? "grayscale(1)" : "none";
    context.translate(content.x, content.y);
    context.rotate(content.rotation);
    context.scale(content.sx, content.sy);
    context.drawImage(
      bitmap,
      -item.width / 2,
      -item.height / 2,
      item.width,
      item.height,
    );
    context.restore();
    bitmap.close();
  }
  return canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
}
