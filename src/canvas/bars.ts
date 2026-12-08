import type { BoardContext } from "./board-context";
import type { BoardImage } from "./board-image";
import type { BoardItem } from "./board-item";
import { BoardText } from "./board-text";
import { boundsOf, rectCorners } from "./geometry";
import { itemsBox } from "./groups";
import type { Playback, SelectedGroup, SelectedText, TextStyle } from "./types";
import { zoomOf } from "./viewport";

// Playback bar under a GIF, in screen px: from the GIF's bottom to the bar,
// clearing the size label (8 px gap, about 19 px tall) by 4 px; and the
// width of its element, which the bar sits centered in. It scales with the
// zoom, as the group bar does,
// within 0.7× to 1.5×: still usable zoomed out (at 0.5× it is about as small
// as the size label), not huge zoomed in.
const PLAYBACK_OFFSET = 32;
const PLAYBACK_WIDTH = 320;
const PLAYBACK_MIN_SCALE = 0.7;
const PLAYBACK_MAX_SCALE = 1.5;
// Group bar above a group's top-left, in screen px: from the group's top to
// the bar, as the size label is from the frame. It covers a corner of the
// rotate zone off the top-left corner; the rest still turns the group.
const GROUP_BAR_OFFSET = 8;

// The element of the playback bar and the group bar, which `setupBars`
// places. Made when the canvas mounts, so it comes before the other
// elements the canvas adds to the page.
export function createBarAnchor(host: HTMLElement, signal: AbortSignal) {
  // `reportBars` places it under the GIF or video, or above the group's
  // top-left. Pointer events pass through but on the bar itself.
  const barAnchor = document.createElement("div");
  barAnchor.hidden = true;
  barAnchor.className = "pointer-events-none fixed z-30";
  document.body.append(barAnchor);
  signal.addEventListener("abort", () => barAnchor.remove());
  // The wheel zooms the board over the bar too, as over the GIF under it.
  barAnchor.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      host.dispatchEvent(new WheelEvent(e.type, e));
    },
    { passive: false, signal },
  );
  return barAnchor;
}

// The playback bar, the group bar and the text bar: the element they render
// into, and what they show (see BoardCanvasEvents).
export function setupBars(
  { host, world, images, groups, selected, events, selectionIds }: BoardContext,
  // The element from createBarAnchor.
  barAnchor: HTMLElement,
  isCropping: () => boolean,
  // Whether the selection is one leaf of the layers tree, not a group.
  isSingleLeaf: () => boolean,
  // Whether the item is a GIF or video that plays.
  isPlayable: (image: BoardItem) => image is BoardImage,
) {
  let reportedPlayback: Playback | null = null;
  let reportedGroup: SelectedGroup | null = null;
  let reportedText: SelectedText | null = null;
  // Reports the group selected whole, alone, or else the playback of
  // the only item selected, if it is a GIF or a video, and keeps the
  // bars' element upright and scaled with it: above the group's
  // top-left, or under the GIF or video, centered on the part of it on
  // screen.
  const reportBars = () => {
    const units = selectionIds();
    const group =
      units.size === 1 && !isCropping() ? groups.get([...units][0]) : undefined;
    const [first] = selected;
    const text =
      !group && isSingleLeaf() && first instanceof BoardText && !isCropping()
        ? first
        : null;
    const image =
      !group && selected.size === 1 && isPlayable(first) && !isCropping()
        ? first
        : null;
    const rect = host.getBoundingClientRect();
    // Infinite for a group with no images.
    const frame = group && itemsBox([group.id], images, groups);
    const corners = frame
      ? Number.isFinite(frame.left)
        ? rectCorners(frame)
        : []
      : (text ?? image)
        ? (text ?? image)!.corners()
        : [];
    const box = corners.length
      ? boundsOf(
          corners.map((p) => ({
            x: rect.left + world.x + p.x * world.scale.x,
            y: rect.top + world.y + p.y * world.scale.y,
          })),
        )
      : null;
    const onScreen =
      box !== null &&
      box.left < rect.right &&
      box.right > rect.left &&
      box.top < rect.bottom &&
      box.bottom > rect.top;
    barAnchor.hidden = !onScreen;
    if (box && onScreen) {
      const scale = Math.min(
        PLAYBACK_MAX_SCALE,
        Math.max(PLAYBACK_MIN_SCALE, zoomOf(world)),
      );
      if (group || text) {
        // Above the group or text, from the left of the part of it on
        // screen.
        barAnchor.style.left = `${Math.max(box.left, rect.left)}px`;
        barAnchor.style.top = `${box.top - GROUP_BAR_OFFSET}px`;
        barAnchor.style.transformOrigin = "0 0";
      } else {
        const center =
          (Math.max(box.left, rect.left) + Math.min(box.right, rect.right)) / 2;
        barAnchor.style.left = `${center - PLAYBACK_WIDTH / 2}px`;
        barAnchor.style.top = `${box.bottom + PLAYBACK_OFFSET}px`;
        barAnchor.style.transformOrigin = "50% 0";
      }
      barAnchor.style.width = `${PLAYBACK_WIDTH}px`;
      barAnchor.style.transform = `scale(${scale})`;
    }
    let next: Playback | null = null;
    if (image) {
      const common = {
        playing: image.isPlaying,
        loop: image.loop,
        speed: image.speed,
        anchor: barAnchor,
      };
      next =
        image.asset.kind === "video"
          ? {
              ...common,
              kind: "video",
              muted: image.muted,
              volume: image.volume,
              time: image.time,
              duration: image.duration,
            }
          : {
              ...common,
              kind: "animated",
              frame: image.frameIndex,
              frameCount: image.asset.frameCount!,
              source: image.asset.original!,
            };
    }
    const last: Record<string, unknown> | null = reportedPlayback;
    if (
      !next || !last
        ? next !== last
        : Object.entries(next).some(([key, value]) => value !== last[key])
    ) {
      reportedPlayback = next;
      events.onPlaybackChange(next);
    }
    if (
      group?.id !== reportedGroup?.id ||
      group?.style !== reportedGroup?.style
    ) {
      reportedGroup = group
        ? { id: group.id, style: group.style, anchor: barAnchor }
        : null;
      events.onSelectedGroupChange(reportedGroup);
    }
    const textStyle: TextStyle | null = text && {
      fontSize: text.fontSize,
      color: text.color,
      background: text.background,
      backgroundColor: text.backgroundColor,
      align: text.align,
      verticalAlign: text.verticalAlign,
      resize: text.resize,
      bold: text.bold,
      italic: text.italic,
      underline: text.underline,
    };
    if (
      text?.id !== reportedText?.id ||
      (textStyle &&
        (Object.keys(textStyle) as (keyof TextStyle)[]).some(
          (key) => textStyle[key] !== reportedText!.style[key],
        ))
    ) {
      reportedText =
        text && textStyle
          ? { id: text.id, style: textStyle, anchor: barAnchor }
          : null;
      events.onSelectedTextChange(reportedText);
    }
  };
  return reportBars;
}
