import type { BoardItem } from "./board-item";
import {
  boundsOf,
  boundsOfRects,
  type Rect,
  type RoundedRect,
} from "./geometry";

// A group of items, as in Figma: only a set, with no transform of its own.
// Its children are the images and groups whose `parentId` is its id.
export interface Group {
  id: string;
  // Group it is in; null at the board's root.
  parentId: string | null;
  // Shown in the layers panel; empty shows "Group" instead.
  name: string;
  // 0 to 1, multiplying the opacity of everything in it.
  opacity: number;
  // A layout group keeps its children in rows (see layout-groups.ts); null
  // for a plain group.
  layout: GroupLayout | null;
  // Background, border and padding; NO_STYLE has none. Replaced whole,
  // never changed in place.
  style: GroupStyle;
}

// Background, border and padding of a group. The background and border
// lie over its frame (see groupFrames) and under its children, and fade
// with the group's opacity.
export interface GroupStyle {
  // Background: a "#rrggbb" color, and its opacity, 0 to 1; 0 draws none.
  fill: string;
  fillOpacity: number;
  // Border, inside the frame: a "#rrggbb" color, and its width in world px;
  // 0 draws none. It takes room as in CSS: the frame grows by it, outside
  // the padding, so no child lies under it.
  stroke: string;
  strokeWidth: number;
  // Corners of both, in world px; shrunk to fit a small frame, as in CSS.
  // The children are cut to them too (see clipOf).
  radius: number;
  // Space between the border and the children: on the left and right, and
  // above and below, in world px. Stays when the group scales, like the
  // border.
  paddingX: number;
  paddingY: number;
}

// Largest border width, corner radius, padding and layout gap the fields
// take, in world px: far past any use, so a typo of extra zeros can't blow
// up the board, and far from where positions lose precision.
export const GROUP_FIELD_MAX = 10_000;

// How far a group's frame lies out from the box around its children, on
// the left and right, and above and below: its padding and its border.
export const frameInset = (style: GroupStyle) => ({
  x: style.paddingX + style.strokeWidth,
  y: style.paddingY + style.strokeWidth,
});

// Turning on a background or border starts from these colors: neutral
// grays that stand out on the board's zinc-900.
export const NO_STYLE: GroupStyle = {
  fill: "#3a3a3a",
  fillOpacity: 0,
  stroke: "#a0a0a0",
  strokeWidth: 0,
  radius: 0,
  paddingX: 0,
  paddingY: 0,
};

export const sameStyle = (a: GroupStyle, b: GroupStyle) =>
  (Object.keys(a) as (keyof GroupStyle)[]).every((key) => a[key] === b[key]);

// Whether `style` draws anything.
export const isStyled = (style: GroupStyle) =>
  style.fillOpacity > 0 || style.strokeWidth > 0;

// Rows of a layout group. Its children run in z-order, topmost first, left
// to right; a child starts a new row once the row's children plus `wrapGap`
// after each would pass `rowWidth`, or the widest child when that is wider
// (see flowRows), and the children are placed `gapX`
// apart in a row, and rows `gapY` apart. Changing a gap alone keeps
// `wrapGap`, so the rows stay; a resize sets it to `gapX`.
export interface GroupLayout {
  gapX: number;
  gapY: number;
  rowWidth: number;
  wrapGap: number;
}

// The board's groups by id. Shared by the canvas and the history, which
// changes it in place on undo, redo and sync.
export type Groups = Map<string, Group>;

// Ids of the groups `parentId` is in, from it out to the outermost.
export function ancestorsOf(parentId: string | null, groups: Groups) {
  const ids: string[] = [];
  for (let id = parentId; id !== null; id = groups.get(id)?.parentId ?? null) {
    ids.push(id);
  }
  return ids;
}

// Frame of each group `images` are in, from those images alone, by id: the
// box around the frames of its images and the frames of its groups, grown
// by its padding and border. A parent missing from `groups` gets none.
export function groupFrames(images: BoardItem[], groups: Groups) {
  // Box around each group's children so far.
  const inner = new Map<string, Rect>();
  const add = (id: string | null, box: Rect) => {
    if (id === null || !groups.has(id)) return;
    const was = inner.get(id);
    inner.set(id, was ? boundsOfRects([was, box]) : box);
  };
  const depths = new Map<string, number>();
  for (const image of images) {
    add(image.parentId, boundsOf(image.corners()));
    const path = ancestorsOf(image.parentId, groups);
    path.forEach((id, i) => depths.set(id, path.length - i));
  }
  const frames = new Map<string, Rect>();
  // Innermost first, so each frame is done before its parent takes it.
  for (const [id] of [...depths].sort((a, b) => b[1] - a[1])) {
    const box = inner.get(id);
    if (!box) continue;
    const { parentId, style } = groups.get(id)!;
    const inset = frameInset(style);
    const frame = {
      left: box.left - inset.x,
      top: box.top - inset.y,
      right: box.right + inset.x,
      bottom: box.bottom + inset.y,
    };
    frames.set(id, frame);
    add(parentId, frame);
  }
  return frames;
}

// Box around the items with `ids`: an image's frame, a group's frame (see
// groupFrames). Infinite with none.
export function itemsBox(
  ids: Iterable<string>,
  images: BoardItem[],
  groups: Groups,
) {
  const wanted = new Set(ids);
  const inside = imagesIn(wanted, images, groups);
  const frames = groupFrames(inside, groups);
  return boundsOfRects([
    ...inside
      .filter((image) => wanted.has(image.id))
      .map((image) => boundsOf(image.corners())),
    ...[...wanted].flatMap((id) => frames.get(id) ?? []),
  ]);
}

// Box around `images` and the frames of the groups they are in, from those
// images alone. Infinite with none.
export function boundsWithFrames(images: BoardItem[], groups: Groups) {
  return boundsOfRects([
    ...images.map((image) => boundsOf(image.corners())),
    ...groupFrames(images, groups).values(),
  ]);
}

// What `style` draws over `frame`: the background's corner radius, and the
// border, or null without one, as a line centered on a box inset by half
// its width, so it lies inside the frame.
export function styleShapes(style: GroupStyle, frame: Rect) {
  const width = frame.right - frame.left;
  const height = frame.bottom - frame.top;
  const radius = Math.min(style.radius, width / 2, height / 2);
  const line = Math.min(style.strokeWidth, width / 2, height / 2);
  return {
    radius,
    border:
      line > 0
        ? {
            left: frame.left + line / 2,
            top: frame.top + line / 2,
            width: width - line,
            height: height - line,
            radius: Math.max(radius - line / 2, 0),
            line,
          }
        : null,
  };
}

// Rounded box a group with `style` cuts its children to over `frame`, as
// Figma's clip content: inside the border, rounded as its inner edge. Null
// when that has no rounded corners: the children are inside it anyway.
export function clipOf(style: GroupStyle, frame: Rect): RoundedRect | null {
  const { radius, border } = styleShapes(style, frame);
  const line = border?.line ?? 0;
  if (radius <= line) return null;
  return {
    left: frame.left + line,
    top: frame.top + line,
    right: frame.right - line,
    bottom: frame.bottom - line,
    radius: radius - line,
  };
}

// Rounded boxes the groups `parentId` is in cut their items to (see
// clipOf), from their `frames` (see groupFrames).
export function groupClips(
  parentId: string | null,
  groups: Groups,
  frames: Map<string, Rect>,
) {
  return ancestorsOf(parentId, groups).flatMap((id) => {
    const frame = frames.get(id);
    return (frame && clipOf(groups.get(id)!.style, frame)) ?? [];
  });
}

// Opacity the groups `parentId` is in give their items, together.
export function groupOpacity(parentId: string | null, groups: Groups) {
  return ancestorsOf(parentId, groups).reduce(
    (opacity, id) => opacity * groups.get(id)!.opacity,
    1,
  );
}

// Per group, how many images it holds at any depth, and how many of them
// are selected.
function countLeaves(
  images: BoardItem[],
  groups: Groups,
  selected: Set<BoardItem>,
) {
  const total = new Map<string, number>();
  const picked = new Map<string, number>();
  for (const image of images) {
    for (const id of ancestorsOf(image.parentId, groups)) {
      total.set(id, (total.get(id) ?? 0) + 1);
      if (selected.has(image)) picked.set(id, (picked.get(id) ?? 0) + 1);
    }
  }
  return (id: string) => total.get(id) === picked.get(id);
}

// What the selection holds as whole items, by id: each selected image, or
// its outermost group whose images are all selected.
export function selectionUnits(
  images: BoardItem[],
  groups: Groups,
  selected: Set<BoardItem>,
) {
  const isWhole = countLeaves(images, groups, selected);
  const units = new Set<string>();
  for (const image of images) {
    if (!selected.has(image)) continue;
    let unit = image.id;
    for (const id of ancestorsOf(image.parentId, groups)) {
      if (!isWhole(id)) break;
      unit = id;
    }
    units.add(unit);
  }
  return units;
}

// Children of each group, and of the root under null, by id, bottom first.
// Each sits where its lowest image is, so the order follows `images` as
// long as every group's images are next to each other there. Groups with
// no images are left out.
export function childrenOf(images: BoardItem[], groups: Groups) {
  const children = new Map<string | null, string[]>();
  const seen = new Set<string>();
  for (const image of images) {
    let id = image.id;
    for (const parent of [...ancestorsOf(image.parentId, groups), null]) {
      if (seen.has(id)) break;
      seen.add(id);
      const list = children.get(parent);
      if (list) list.push(id);
      else children.set(parent, [id]);
      if (parent === null) break;
      id = parent;
    }
  }
  return children;
}

// Ids of the images, depth first from the root, bottom first.
export function flatten(children: Map<string | null, string[]>) {
  const ids: string[] = [];
  const walk = (parent: string | null) => {
    for (const id of children.get(parent) ?? []) {
      if (children.has(id)) walk(id);
      else ids.push(id);
    }
  };
  walk(null);
  return ids;
}

// `images` in z-order with each group's images next to each other: a
// group stays where its lowest image is.
export function sortByTree(images: BoardItem[], groups: Groups) {
  const byId = new Map(images.map((image) => [image.id, image]));
  return flatten(childrenOf(images, groups)).map((id) => byId.get(id)!);
}

// Reorders the items in each group, and at the root, with `reorder`, which
// gets a parent's children by id, bottom first, and whether each is one of
// the selected `units` (see `selectionUnits`). Returns the images in the
// new z-order.
export function reorderInParents(
  images: BoardItem[],
  groups: Groups,
  units: ReadonlySet<string>,
  reorder: (ids: string[], isSelected: (id: string) => boolean) => string[],
) {
  const byId = new Map(images.map((image) => [image.id, image]));
  const children = childrenOf(images, groups);
  for (const [parent, ids] of children) {
    // A selected group, or one in it, moves as a block; its inside stays.
    if (
      parent !== null &&
      [parent, ...ancestorsOf(groups.get(parent)!.parentId, groups)].some(
        (id) => units.has(id),
      )
    ) {
      continue;
    }
    children.set(
      parent,
      reorder(ids, (id) => units.has(id)),
    );
  }
  return flatten(children).map((id) => byId.get(id)!);
}

// Effective parents of the doc's items: a parent that is missing, or not a
// group, is the root; so is one group of each cycle (the lowest id, so
// every device picks the same), which merging two devices' edits can make
// when each moved a group into the other.
export function resolveParents(
  entries: { id: string; isGroup: boolean; parentId: string | null }[],
) {
  const groupIds = new Set(entries.filter((e) => e.isGroup).map((e) => e.id));
  const parents = new Map<string, string | null>();
  for (const { id, parentId } of entries) {
    parents.set(
      id,
      parentId !== null && groupIds.has(parentId) ? parentId : null,
    );
  }
  const done = new Set<string>();
  for (const start of groupIds) {
    const path: string[] = [];
    let id: string | null = start;
    while (id !== null && !done.has(id)) {
      const at = path.indexOf(id);
      if (at >= 0) {
        const cycle = path.slice(at);
        parents.set(
          cycle.reduce((a, b) => (b < a ? b : a)),
          null,
        );
        break;
      }
      path.push(id);
      id = parents.get(id)!;
    }
    for (const visited of path) done.add(visited);
  }
  return parents;
}

// Every image and group as the layers panel lists them: depth first, each
// parent's children top first, a group just before its children.
export function layerOrder(images: BoardItem[], groups: Groups) {
  const children = childrenOf(images, groups);
  const ids: string[] = [];
  const walk = (parent: string | null) => {
    for (const id of (children.get(parent) ?? []).toReversed()) {
      ids.push(id);
      if (children.has(id)) walk(id);
    }
  };
  walk(null);
  return ids;
}

// The groups among the selected `units` (see `selectionUnits`) and the
// groups in them at any depth: what copying the selection copies.
export function groupsIn(units: ReadonlySet<string>, groups: Groups) {
  return [...groups.values()].filter((group) =>
    [group.id, ...ancestorsOf(group.parentId, groups)].some((id) =>
      units.has(id),
    ),
  );
}

// The images in the groups with `ids` at any depth, and the images with
// `ids`, in z-order.
export function imagesIn(
  ids: Iterable<string>,
  images: BoardItem[],
  groups: Groups,
) {
  const wanted = new Set(ids);
  return images.filter(
    (image) =>
      wanted.has(image.id) ||
      ancestorsOf(image.parentId, groups).some((id) => wanted.has(id)),
  );
}
