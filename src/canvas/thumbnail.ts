import { BoardImage } from "./board-image";
import type { BoardItem } from "./board-item";
import { BoardText } from "./board-text";
import { boundsOfRects, type RoundedRect } from "./geometry";
import { grayscaleColor } from "./grayscale";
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
import { underlineOf } from "./text-glyphs";
import { LINE_HEIGHT, textFont } from "./text-layout";

// Long side of a board's thumbnail, in px.
const THUMB_SIDE = 400;
// zinc-900, the board's background.
const BACKGROUND = "#18181e";

// A WebP of every item, fitted into THUMB_SIDE, for the home page; null
// with no images. Drawn with Canvas 2D from the stored variants, so it
// needs no GPU state and works off screen. Reads the images at once: they
// may change or be destroyed while it decodes.
export async function renderThumbnail(images: BoardItem[], groups: Groups) {
  if (!images.length) return null;
  // Letters overflowing a fixed text frame show too.
  const box = boundsOfRects([
    boundsWithFrames(images, groups),
    ...images.flatMap((item) =>
      item instanceof BoardText ? [item.drawnBounds()] : [],
    ),
  ]);
  const scale =
    THUMB_SIDE / Math.max(box.right - box.left, box.bottom - box.top);
  const frames = groupFrames(images, groups);
  // Groups whose background is drawn before an image.
  const placed = new Set<string>();
  const items = images.map((image) => {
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
    if (image instanceof BoardText) {
      const color = (c: string) => (image.grayscale ? grayscaleColor(c) : c);
      const note = {
        clips: groupClips(image.parentId, groups, frames),
        x: image.x,
        y: image.y,
        sx: Math.sign(image.sx),
        sy: Math.sign(image.sy),
        rotation: image.rotation,
        width: image.width,
        height: image.height,
        radii: image.cornerRadii(),
        background: image.background && color(image.background),
        color: color(image.color),
        lines: image.lines(),
        top: image.blockTop(),
        fontSize: image.fontSize,
        style: { bold: image.bold, italic: image.italic },
        underline: image.underline,
        align: image.align,
        opacity: image.opacity * groupOpacity(image.parentId, groups),
      };
      return { backs, picture: null, note };
    }
    if (!(image instanceof BoardImage)) return { backs, picture: null };
    const { asset, content } = image;
    // Px its long side covers on the thumbnail.
    const side =
      Math.max(
        asset.width * Math.abs(image.sx * content.sx),
        asset.height * Math.abs(image.sy * content.sy),
      ) * scale;
    const blobs = image.stillBlobs;
    const picture = {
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
    return { backs, picture };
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
  for (const { backs, picture: item, note } of items) {
    for (const { style, frame, opacity, clips } of backs) {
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
    if (note) {
      context.save();
      clipTo(note.clips);
      context.translate(note.x, note.y);
      context.rotate(note.rotation);
      context.scale(note.sx, note.sy);
      context.globalAlpha = note.opacity;
      if (note.background) {
        context.fillStyle = note.background;
        context.beginPath();
        context.roundRect(
          -note.width / 2,
          -note.height / 2,
          note.width,
          note.height,
          note.radii,
        );
        context.fill();
      }
      // Baselines where CSS puts them: the font's ascent and descent
      // centered in each line.
      context.font = textFont(note.fontSize, note.style);
      context.fillStyle = note.color;
      context.textAlign = note.align;
      const metrics = context.measureText("Hg");
      const line = note.fontSize * LINE_HEIGHT;
      const baseline =
        line / 2 +
        (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
      const x = { left: -0.5, center: 0, right: 0.5 }[note.align] * note.width;
      const underline = underlineOf(note.fontSize, note.style);
      note.lines.forEach((text, i) => {
        const y = note.top + i * line + baseline;
        context.fillText(text, x, y);
        if (!note.underline) return;
        const width = context.measureText(text).width;
        const left = x - { left: 0, center: 0.5, right: 1 }[note.align] * width;
        context.fillRect(
          left,
          y + underline.offset,
          width,
          underline.thickness,
        );
      });
      context.restore();
      continue;
    }
    if (!item) continue;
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
