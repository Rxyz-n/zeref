import type { Container, Graphics } from "pixi.js";

import { isTextField } from "@/lib/dom";
import { matchesShortcut, SHORTCUTS } from "@/lib/shortcuts";

import type { BoardItem } from "./board-item";
import {
  BoardText,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  TEXT_MAX_LENGTH,
  type TextAlign,
  type TextVerticalAlign,
} from "./board-text";
import { claim, isClaimed } from "./claim";
import type { Point } from "./geometry";
import { grayscaleColor } from "./grayscale";
import { snapBox, snapToGrid, type GridSnap } from "./grid";
import { editsOf, type EditState } from "./history-fields";
import { hitTest, SELECTION_COLOR } from "./selection";
import {
  BOLD_WEIGHT,
  fontsLoaded,
  LINE_HEIGHT,
  loadFonts,
  REGULAR_WEIGHT,
  TEXT_FONT_FAMILY,
} from "./text-layout";
import { screenToWorld, worldToScreen, zoomOf } from "./viewport";

// Screen px a press may move and still count as a click, not a drag.
const CLICK_SLOP = 4;
// Screen px the font size of new text is about, before rounding.
const NEW_FONT_SCREEN_SIZE = 24;
// Gap between the box being drawn and its size label, in screen px.
const LABEL_GAP = 8;

// Where text lines up, kept on this device for every board: the last
// alignment picked, which new text takes.
const ALIGN_KEY = "zeref:text-align";

export function textAlignDefaults(): {
  align: TextAlign;
  verticalAlign: TextVerticalAlign;
} {
  try {
    const saved = JSON.parse(localStorage.getItem(ALIGN_KEY) ?? "{}");
    return {
      align: ["left", "center", "right"].includes(saved.align)
        ? saved.align
        : "left",
      verticalAlign: ["top", "middle", "bottom"].includes(saved.verticalAlign)
        ? saved.verticalAlign
        : "top",
    };
  } catch {
    return { align: "left", verticalAlign: "top" };
  }
}

export function saveTextAlignDefaults(
  patch: Partial<ReturnType<typeof textAlignDefaults>>,
) {
  localStorage.setItem(
    ALIGN_KEY,
    JSON.stringify({ ...textAlignDefaults(), ...patch }),
  );
}

// The last font size picked, kept on this device for every board: new text
// takes it, in board px. Until one is picked, new text is sized for the
// zoom.
const FONT_SIZE_KEY = "zeref:text-font-size";

export function saveTextFontSize(size: number) {
  localStorage.setItem(FONT_SIZE_KEY, String(size));
}

// `size` rounded to a usual font size, the closest by ratio: 1, 1.25, 1.5
// or 1.75 times a power of two (…, 12, 14, 16, 20, 24, 28, 32, 40, 48, …).
export function roundFontSize(size: number) {
  const power = 2 ** Math.floor(Math.log2(size));
  const steps = [1, 1.25, 1.5, 1.75, 2].map((k) => k * power);
  return steps.reduce((best, step) =>
    Math.abs(Math.log(step / size)) < Math.abs(Math.log(best / size))
      ? step
      : best,
  );
}

// New text in the board's style, at the last font size picked or else the
// one for the zoom. Off the board, with a frame not yet fit to it.
export function newText(text: string, world: Container) {
  const saved = Number(localStorage.getItem(FONT_SIZE_KEY));
  const item = new BoardText(
    text,
    saved >= FONT_SIZE_MIN && saved <= FONT_SIZE_MAX
      ? saved
      : roundFontSize(NEW_FONT_SCREEN_SIZE / zoomOf(world)),
  );
  Object.assign(item, textAlignDefaults());
  return item;
}

export interface TextToolDeps {
  // Selects the item alone.
  select: (item: BoardItem) => void;
  // Whether the selection is one item, not a group even of one.
  isSingleLeaf: () => boolean;
  // Whether the board is busy with something else: cropping.
  isBusy: () => boolean;
  isSpaceDown: () => boolean;
  // Side of the transform frame under the screen point, from its top
  // clockwise, or null.
  edgeAt: (point: Point) => number | null;
  // Records the board's changes as one undo step.
  commit: () => void;
  // Adds or takes off an item not yet committed, in z-order on top.
  add: (item: BoardItem) => void;
  remove: (item: BoardItem) => void;
  requestRender: () => void;
  // Fires when the text tool turns on or off.
  onToolChange: (on: boolean) => void;
}

// The text tool and text editing.
// - Tool (T, or the toolbar button): the cursor is a text cursor; a click
//   adds auto-width text there, a drag fixed text the size of the box drawn
//   (snapped to the grid when snapping), a click on text edits it. Either
//   way the tool turns off. Escape or T again turns it off without adding
//   anything; Escape mid-drag drops the box. Space and the middle button
//   still pan.
// - Editing (double-click or Enter on the one selected text, or a new one):
//   a textarea over the item, matched to its zoom, angle and font, while
//   the canvas hides its letters. Escape, Ctrl/⌘ Enter or a click elsewhere
//   ends it as one undo step; empty text is taken off, a new item leaving
//   no step at all. The text bar keeps it going: its buttons leave the
//   focus in the textarea, and it ends once the focus leaves the bar's
//   fields for elsewhere.
export function setupTextTool(
  host: HTMLElement,
  // The element the text bar renders into.
  bar: HTMLElement,
  world: Container,
  images: BoardItem[],
  selected: Set<BoardItem>,
  overlay: Graphics,
  gridSnap: GridSnap,
  deps: TextToolDeps,
  signal: AbortSignal,
) {
  let active = false;
  let drag: { start: Point; at: Point; moved: boolean } | null = null;
  let editing: {
    text: BoardText;
    isNew: boolean;
    textarea: HTMLTextAreaElement;
    // The text as editing found it, letters, style and frame.
    before: EditState;
  } | null = null;

  const toWorld = (p: Point) => screenToWorld(world, p);
  const toScreen = (p: Point) => worldToScreen(world, p);
  const pointerAt = (e: MouseEvent) => {
    const rect = host.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const setActive = (on: boolean) => {
    if (on === active) return;
    active = on;
    drag = null;
    host.style.cursor = on ? "text" : "";
    deps.onToolChange(on);
    deps.requestRender();
  };

  // Size label of the box being drawn.
  const label = document.createElement("div");
  label.hidden = true;
  label.className =
    "pointer-events-none fixed z-30 -translate-x-1/2 rounded-sm bg-iris-400 px-1 py-px text-[0.6875rem] font-medium whitespace-nowrap text-white tabular-nums";
  host.append(label);
  signal.addEventListener("abort", () => label.remove());

  // The box drawn, in world coordinates, snapped to the grid when snapping.
  const boxOf = (a: Point, b: Point) => {
    const size = gridSnap();
    const snap = (v: number) => (size ? snapToGrid(v, size) : v);
    const p = toWorld(a);
    const q = toWorld(b);
    return {
      left: snap(Math.min(p.x, q.x)),
      top: snap(Math.min(p.y, q.y)),
      right: snap(Math.max(p.x, q.x)),
      bottom: snap(Math.max(p.y, q.y)),
    };
  };

  // Ahead of transform and selection, which would select instead.
  host.addEventListener(
    "pointerdown",
    (e) => {
      if (!active || e.button !== 0 || isClaimed(e) || deps.isSpaceDown()) {
        return;
      }
      claim(e);
      host.setPointerCapture(e.pointerId);
      const at = pointerAt(e);
      drag = { start: at, at, moved: false };
    },
    { capture: true, signal },
  );
  host.addEventListener(
    "pointermove",
    (e) => {
      // After transform's and selection's, which set their own cursor.
      if (active) host.style.cursor = "text";
      if (!drag) return;
      drag.at = pointerAt(e);
      drag.moved ||=
        Math.hypot(drag.at.x - drag.start.x, drag.at.y - drag.start.y) >
        CLICK_SLOP;
    },
    { signal },
  );
  host.addEventListener(
    "pointerup",
    () => {
      if (!drag) return;
      const { start, at, moved } = drag;
      drag = null;
      label.hidden = true;
      setActive(false);
      const point = toWorld(start);
      if (!moved) {
        // Text there is edited instead.
        const hit = hitTest(images, point);
        if (hit instanceof BoardText) {
          deps.select(hit);
          edit(hit, false);
          return;
        }
      }
      const text = newText("", world);
      if (moved) {
        const box = boxOf(start, at);
        text.resize = "fixed";
        text.frame = {
          width: Math.max(1, box.right - box.left),
          height: Math.max(1, box.bottom - box.top),
        };
        text.x = (box.left + box.right) / 2;
        text.y = (box.top + box.bottom) / 2;
      } else {
        // The line on the click, starting there.
        text.fit();
        const shift = { left: 0.5, center: 0, right: -0.5 }[text.align];
        text.x = point.x + shift * text.width;
        text.y = point.y;
        const size = gridSnap();
        if (size) {
          const snap = snapBox(text.bounds(), size);
          text.x += snap.x;
          text.y += snap.y;
        }
      }
      void text.init();
      deps.add(text);
      deps.select(text);
      edit(text, true);
    },
    { signal },
  );
  host.addEventListener(
    "pointercancel",
    () => {
      drag = null;
      label.hidden = true;
    },
    { signal },
  );

  // Ends editing, recording the text as one undo step.
  const finish = () => {
    if (!editing) return;
    const { text, isNew, textarea } = editing;
    editing = null;
    textarea.remove();
    text.editing = false;
    if (text.text.trim() === "") {
      deps.remove(text);
      // Never recorded: nothing to undo.
      if (isNew) text.destroy();
      else deps.commit();
    } else if (fontsLoaded(text.fontSize, text, text.text)) {
      text.fit();
      deps.commit();
    } else {
      // Recorded once its letters measure in their fonts, so the frame
      // saved fits them. Edited again by then, that edit records it.
      void loadFonts(text.fontSize, text, text.text).then(() => {
        if (editing?.text === text) return;
        text.fit();
        deps.commit();
        deps.requestRender();
      });
    }
    deps.requestRender();
  };

  // Ends editing without recording it: a new text is taken off, another
  // goes back to how editing found it.
  const cancel = () => {
    if (!editing) return;
    const { text, isNew, textarea, before } = editing;
    editing = null;
    textarea.remove();
    text.editing = false;
    if (isNew) {
      deps.remove(text);
      text.destroy();
    } else Object.assign(text, before);
    deps.requestRender();
  };

  // Whether ending editing now would record a change.
  const hasChanges = () => {
    if (!editing) return false;
    const { text, isNew, before } = editing;
    if (isNew) return text.text.trim() !== "";
    return JSON.stringify(editsOf(text)) !== JSON.stringify(before);
  };

  const edit = (text: BoardText, isNew: boolean) => {
    finish();
    text.editing = true;
    const textarea = document.createElement("textarea");
    textarea.value = text.text;
    textarea.maxLength = TEXT_MAX_LENGTH;
    textarea.spellcheck = false;
    textarea.autocomplete = "off";
    textarea.className =
      "fixed z-20 m-0 resize-none overflow-hidden border-0 bg-transparent p-0 outline-none";
    Object.assign(textarea.style, {
      left: "0",
      top: "0",
      fontFamily: TEXT_FONT_FAMILY.map((f) =>
        f === "sans-serif" ? f : `"${f}"`,
      ).join(", "),
      lineHeight: String(LINE_HEIGHT),
      overflowWrap: "anywhere",
      wordBreak: "normal",
      // As wrapText breaks lines: Japanese by the strict rules, and
      // full-width marks keep their width, as on the canvas.
      lineBreak: "strict",
      textSpacingTrim: "space-all",
      // A solid line, as on the canvas.
      textDecorationSkipInk: "none",
      transformOrigin: "50% 50%",
    });
    textarea.addEventListener("input", () => {
      text.text = textarea.value;
      text.fit();
      deps.requestRender();
      // Measured with a fallback font until new letters' fonts load.
      if (fontsLoaded(text.fontSize, text, text.text)) return;
      void loadFonts(text.fontSize, text, text.text).then(() => {
        if (editing?.text !== text) return;
        text.fit();
        deps.requestRender();
      });
    });
    textarea.addEventListener("keydown", (e) => {
      // Escape ends what an input method is composing, not the editing.
      if (e.isComposing || e.keyCode === 229) return;
      if (
        e.key === "Escape" ||
        (e.key === "Enter" && (e.ctrlKey || e.metaKey))
      ) {
        e.preventDefault();
        finish();
      }
    });
    textarea.addEventListener("blur", (e) => {
      // Switching to another window keeps editing, as in Figma; so does a
      // field of the text bar.
      if (!document.hasFocus() || bar.contains(e.relatedTarget as Node)) {
        return;
      }
      finish();
    });
    // The wheel zooms and pans the board over the text too.
    textarea.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        host.dispatchEvent(new WheelEvent(e.type, e));
      },
      { passive: false },
    );
    document.body.append(textarea);
    editing = { text, isNew, textarea, before: editsOf(text) };
    place();
    textarea.focus();
    textarea.select();
    deps.requestRender();
  };
  signal.addEventListener("abort", cancel);
  // Focus leaving the text bar's fields, but for the textarea, ends editing.
  bar.addEventListener(
    "focusout",
    (e) => {
      if (!editing || !document.hasFocus()) return;
      const to = e.relatedTarget as Node | null;
      if (to === editing.textarea || bar.contains(to)) return;
      finish();
    },
    { signal },
  );

  // Keeps the textarea over the lines on screen: same width, lines, font
  // and zoom, turned with the item, but never mirrored.
  const place = () => {
    if (!editing) return;
    const { text, textarea } = editing;
    const wrap = text.resize !== "auto-width";
    const color = text.grayscale ? grayscaleColor(text.color) : text.color;
    const block = text.blockHeight();
    Object.assign(textarea.style, {
      width: `${text.width}px`,
      height: `${block}px`,
      fontSize: `${text.fontSize}px`,
      fontWeight: String(text.bold ? BOLD_WEIGHT : REGULAR_WEIGHT),
      fontStyle: text.italic ? "italic" : "normal",
      textDecoration: text.underline ? "underline" : "none",
      color,
      caretColor: color,
      textAlign: text.align,
      whiteSpace: wrap ? "pre-wrap" : "pre",
    });
    // Lines the browser breaks into more than the canvas still all show:
    // the textarea grows down to fit them.
    const more =
      textarea.scrollHeight > block + (text.fontSize * LINE_HEIGHT) / 2;
    const height = more ? textarea.scrollHeight : block;
    textarea.style.height = `${height}px`;
    const top = text.blockTop();
    const center = toScreen(text.toWorld({ x: 0, y: top + height / 2 }));
    const rect = host.getBoundingClientRect();
    const angle = world.scale.x < 0 ? -text.rotation : text.rotation;
    textarea.style.transform = `translate(${rect.left + center.x}px, ${rect.top + center.y}px) translate(-50%, -50%) rotate(${angle}rad) scale(${zoomOf(world)})`;
    // A line wider than the box would scroll it.
    textarea.scrollLeft = 0;
    textarea.scrollTop = 0;
  };

  // Double-click on the one selected text edits it. After the double-click
  // that enters a group, so one in a group is entered first. On a side of
  // its frame, it fits the frame to the text, as in Figma: the left or
  // right side makes it auto-width, the top or bottom auto-height.
  host.addEventListener(
    "dblclick",
    (e) => {
      if (editing || deps.isBusy() || !deps.isSingleLeaf()) return;
      const [item] = selected;
      if (!(item instanceof BoardText)) return;
      const edge = deps.edgeAt(pointerAt(e));
      if (edge !== null) {
        item.resize = edge % 2 ? "auto-width" : "auto-height";
        item.fit();
        deps.commit();
        return;
      }
      const p = toWorld(pointerAt(e));
      if (item.contains(p.x, p.y)) edit(item, false);
    },
    { signal },
  );

  // Capture: ahead of Escape clearing the selection, and of Enter selecting
  // a group's children.
  window.addEventListener(
    "keydown",
    (e) => {
      if (isTextField(e.target) || e.defaultPrevented) return;
      if (e.key === "Escape" && (active || drag)) {
        e.preventDefault();
        if (drag) {
          drag = null;
          label.hidden = true;
          deps.requestRender();
        } else setActive(false);
        return;
      }
      if (matchesShortcut(e, SHORTCUTS.textTool)) {
        e.preventDefault();
        if (!e.repeat && !deps.isBusy()) setActive(!active);
        return;
      }
      if (matchesShortcut(e, SHORTCUTS.editText)) {
        const [item] = selected;
        if (!(item instanceof BoardText) || !deps.isSingleLeaf()) return;
        if (deps.isBusy()) return;
        e.preventDefault();
        edit(item, false);
      }
    },
    { capture: true, signal },
  );

  // Draws the box being drawn, or the frame of the text being edited, and
  // keeps the textarea in place. Call every frame.
  const draw = () => {
    if (editing) {
      place();
      const corners = editing.text.corners().map(toScreen);
      overlay.poly(corners).stroke({ width: 1, color: SELECTION_COLOR });
    }
    if (!drag?.moved) {
      label.hidden = true;
      return;
    }
    const box = boxOf(drag.start, drag.at);
    const a = toScreen({ x: box.left, y: box.top });
    const b = toScreen({ x: box.right, y: box.bottom });
    overlay
      .rect(
        Math.min(a.x, b.x),
        Math.min(a.y, b.y),
        Math.abs(b.x - a.x),
        Math.abs(b.y - a.y),
      )
      .stroke({ width: 1, color: SELECTION_COLOR });
    const rect = host.getBoundingClientRect();
    const round = (v: number) => Math.round(v * 100) / 100;
    label.textContent = `${round(box.right - box.left)} × ${round(box.bottom - box.top)}`;
    label.style.left = `${rect.left + (a.x + b.x) / 2}px`;
    label.style.top = `${rect.top + Math.max(a.y, b.y) + LABEL_GAP}px`;
    label.hidden = false;
  };

  return {
    isActive: () => active,
    setActive,
    // Whether text is being edited: the board holds changes from other tabs
    // until it ends.
    isEditing: () => editing !== null,
    // The text being edited, if any.
    editingText: () => editing?.text ?? null,
    hasChanges,
    // Edits the one selected text, if it is.
    editSelected: () => {
      const [item] = selected;
      if (item instanceof BoardText && deps.isSingleLeaf()) edit(item, false);
    },
    finish,
    cancel,
    draw,
  };
}
