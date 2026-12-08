import { generateNKeysBetween } from "fractional-indexing";

import type { BoardImage, Content } from "./board-image";
import type { BoardItem, ItemType, Radii } from "./board-item";
import {
  BoardText,
  type TextAlign,
  type TextResize,
  type TextVerticalAlign,
} from "./board-text";
import {
  NO_STYLE,
  sameStyle,
  type Group,
  type GroupLayout,
  type GroupStyle,
} from "./groups";

// The fields of board items and groups in the board's Y.Doc, and what undo
// restores of them (see createHistory).

// What undo and redo restore of every item: transform, frame, corners,
// black and white, opacity, the group the item is in, and its name.
export interface BaseEdits {
  x: number;
  y: number;
  sx: number;
  sy: number;
  rotation: number;
  frame: { width: number; height: number };
  radii: Radii;
  grayscale: boolean;
  opacity: number;
  // Null, or missing in older docs, at the root.
  parentId: string | null;
  name: string;
}

// Images and videos add their crop.
export interface ImageEdits extends BaseEdits {
  content: Content;
}

// Text adds its letters and their style.
export interface TextEdits extends BaseEdits {
  text: string;
  resize: TextResize;
  fontSize: number;
  color: string;
  // Null for none.
  background: string | null;
  // Kept while the background is off.
  backgroundColor: string;
  align: TextAlign;
  verticalAlign: TextVerticalAlign;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

export type EditState = ImageEdits | TextEdits;

// Playback settings: saved and synced, but not undo steps. `position` is
// the still frame's (see BoardImage.stillPosition).
export interface SettingsState {
  loop: boolean;
  speed: number;
  muted: boolean;
  volume: number;
  position: number;
}

// An image or video in the board's Y.Doc: a Y.Map with a key per field, so
// edits of different fields on two devices both keep once boards sync.
export interface ItemFields extends ImageEdits, SettingsState {
  type: Exclude<ItemType, "text">;
  assetId: string;
  // Fractional index among the items of the same parent: they sort by it,
  // then by id.
  z: string;
}

// A text item in the board's Y.Doc, as ItemFields.
export interface TextFields extends TextEdits {
  type: "text";
  z: string;
}

// A group in the board's Y.Doc, among the items. See groups.ts.
export interface GroupFields {
  type: "group";
  z: string;
  parentId: string | null;
  // Missing when it has none.
  name?: string;
  // Missing when opaque.
  opacity?: number;
  // A layout group's rows, a key each (see GroupLayout); missing on a plain
  // group.
  gapX?: number;
  gapY?: number;
  rowWidth?: number;
  wrapGap?: number;
  // Its background, border and padding, a key each (see GroupStyle);
  // missing when as in NO_STYLE.
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
  paddingX?: number;
  paddingY?: number;
}

export const LAYOUT_KEYS = ["gapX", "gapY", "rowWidth", "wrapGap"] as const;
export const STYLE_KEYS = [
  "fill",
  "fillOpacity",
  "stroke",
  "strokeWidth",
  "radius",
  "paddingX",
  "paddingY",
] as const;

export const BASE_KEYS = [
  "x",
  "y",
  "sx",
  "sy",
  "rotation",
  "frame",
  "radii",
  "grayscale",
  "opacity",
  "parentId",
  "name",
] as const;
export const IMAGE_KEYS = [...BASE_KEYS, "content"] as const;
export const TEXT_KEYS = [
  ...BASE_KEYS,
  "text",
  "resize",
  "fontSize",
  "color",
  "background",
  "backgroundColor",
  "align",
  "verticalAlign",
  "bold",
  "italic",
  "underline",
] as const;

// Keys of `edits` that undo restores, as a record to read them by.
export const editKeys = (edits: EditState) =>
  ("content" in edits ? IMAGE_KEYS : TEXT_KEYS) as readonly string[];
export const fieldOf = (edits: EditState, key: string) =>
  (edits as unknown as Record<string, unknown>)[key];
export const SETTINGS_KEYS = [
  "loop",
  "speed",
  "muted",
  "volume",
  "position",
] as const;

// The board as last committed or synced: ids in z-order, with their edits,
// and the groups with their parents and names.
export interface Snapshot {
  order: string[];
  edits: Map<string, EditState>;
  groups: Map<string, Omit<Group, "id">>;
}

export const editsOf = (item: BoardItem): EditState => {
  const base: BaseEdits = {
    x: item.x,
    y: item.y,
    sx: item.sx,
    sy: item.sy,
    rotation: item.rotation,
    frame: { ...item.frame },
    radii: [...item.radii],
    grayscale: item.grayscale,
    opacity: item.opacity,
    parentId: item.parentId,
    name: item.name,
  };
  if (!(item instanceof BoardText)) {
    return { ...base, content: { ...(item as BoardImage).content } };
  }
  return {
    ...base,
    text: item.text,
    resize: item.resize,
    fontSize: item.fontSize,
    color: item.color,
    background: item.background,
    backgroundColor: item.backgroundColor,
    align: item.align,
    verticalAlign: item.verticalAlign,
    bold: item.bold,
    italic: item.italic,
    underline: item.underline,
  };
};

export const settingsOf = (image: BoardImage): SettingsState => ({
  loop: image.loop,
  speed: image.speed,
  muted: image.muted,
  volume: image.volume,
  position: image.stillPosition,
});

// Values of one field: numbers, booleans, or small objects and arrays of
// numbers.
export const sameValue = (a: unknown, b: unknown) =>
  a === b || (typeof a === "object" && JSON.stringify(a) === JSON.stringify(b));

// A group's rows from its doc fields; null for a plain group, or one whose
// fields are half written.
export function layoutOf(fields: GroupFields): GroupLayout | null {
  const { gapX, gapY, rowWidth, wrapGap } = fields;
  if (
    gapX === undefined ||
    gapY === undefined ||
    rowWidth === undefined ||
    wrapGap === undefined
  ) {
    return null;
  }
  return { gapX, gapY, rowWidth, wrapGap };
}

// A group's background, border and padding from its doc fields, NO_STYLE's
// for the missing ones.
export function styleOf(fields: GroupFields): GroupStyle {
  return {
    fill: fields.fill ?? NO_STYLE.fill,
    fillOpacity: fields.fillOpacity ?? NO_STYLE.fillOpacity,
    stroke: fields.stroke ?? NO_STYLE.stroke,
    strokeWidth: fields.strokeWidth ?? NO_STYLE.strokeWidth,
    radius: fields.radius ?? NO_STYLE.radius,
    paddingX: fields.paddingX ?? NO_STYLE.paddingX,
    paddingY: fields.paddingY ?? NO_STYLE.paddingY,
  };
}

// The doc fields of `style`: the ones not as in NO_STYLE.
export function styleFields(style: GroupStyle): Partial<GroupStyle> {
  return Object.fromEntries(
    STYLE_KEYS.filter((key) => style[key] !== NO_STYLE[key]).map((key) => [
      key,
      style[key],
    ]),
  );
}

// Plain code unit order, as fractional indexes compare.
export function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// New fractional indexes for the items of `order` (bottom first) whose
// index in `zOf` would put them out of order, or which have none. Keeps the
// most indexes it can: the longest run of strictly rising ones.
export function orderKeys(order: string[], zOf: Map<string, string>) {
  const keys = order.map((id) => zOf.get(id));
  const n = keys.length;
  // Longest strictly rising run: `tails[k]` ends the best run of length
  // k + 1 found so far, `prev` links each item to the one before it.
  const tails: number[] = [];
  const prev = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const key = keys[i];
    if (key === undefined) continue;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (keys[tails[mid]]! < key) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const kept = new Set<number>();
  for (let i = tails.at(-1) ?? -1; i >= 0; i = prev[i]) kept.add(i);
  const fresh = new Map<string, string>();
  for (let i = 0; i < n;) {
    if (kept.has(i)) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && !kept.has(j)) j++;
    const made = generateNKeysBetween(
      i > 0 ? keys[i - 1]! : null,
      j < n ? keys[j]! : null,
      j - i,
    );
    for (let k = i; k < j; k++) {
      keys[k] = made[k - i];
      fresh.set(order[k], made[k - i]);
    }
    i = j;
  }
  return fresh;
}

export function isSame(a: Snapshot, b: Snapshot) {
  if (a.order.length !== b.order.length) return false;
  if (a.groups.size !== b.groups.size) return false;
  for (const [id, { parentId, name, opacity, layout, style }] of a.groups) {
    const other = b.groups.get(id);
    if (
      other?.parentId !== parentId ||
      other.name !== name ||
      other.opacity !== opacity ||
      !sameValue(other.layout, layout) ||
      !sameStyle(other.style, style)
    ) {
      return false;
    }
  }
  return a.order.every((id, i) => {
    if (id !== b.order[i]) return false;
    const s = a.edits.get(id)!;
    const t = b.edits.get(id)!;
    return editKeys(s).every((key) =>
      sameValue(fieldOf(s, key), fieldOf(t, key)),
    );
  });
}
