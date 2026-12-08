import { isMediaType } from "@/lib/dom";
import { itemRefs } from "@/storage/board-doc";
import { holdRefs } from "@/storage/cleanup";

import type { BoardContext } from "./board-context";
import { BoardImage } from "./board-image";
import type { BoardItem } from "./board-item";
import { BoardText, TEXT_MAX_LENGTH } from "./board-text";
import type { Point } from "./geometry";
import { snapBox } from "./grid";
import {
  ancestorsOf,
  boundsWithFrames,
  groupsIn,
  sortByTree,
  type Group,
} from "./groups";
import type { ImageAsset } from "./image-asset";
import { loadFonts } from "./text-layout";
import { newText } from "./text-tool";
import { zoomOf } from "./viewport";

// Screen px between duplicates and their originals, when not snapping.
const DUPLICATE_OFFSET = 20;

// Items last copied or cut, in z-order, as they were then. Off any board and
// never drawn; paste adds clones of them. Kept for the tab, so items paste
// into other boards too. Every item type copies by its own `clone()`.
let clipboard: BoardItem[] = [];
// The groups copied with them, as they were then: a pasted copy of each is
// a new group.
let clipboardGroups: Group[] = [];
// What the copy wrote to the system clipboard: the copied texts' letters.
// Paste takes the items while the system clipboard still holds it.
let clipboardText = "";
// Paste needs their assets and still frames, so cleanup keeps them.
holdRefs(() =>
  clipboard.flatMap((item) =>
    item instanceof BoardImage
      ? itemRefs(item.asset.id, item.stillPosition)
      : [],
  ),
);

// Copy, paste and duplicate of the board's items.
export function setupClipboard(
  ctx: BoardContext,
  // Keeps an asset for the board's items, and finds one (see createHistory).
  addAsset: (asset: ImageAsset) => void,
  assetOf: (assetId: string) => ImageAsset | "loading" | "missing",
  // Whether the board's shortcuts wait: cropping, or editing text.
  keysBusy: () => boolean,
  // Last pointer position over the board, in client coordinates.
  pointer: () => Point | null,
) {
  const {
    app,
    host,
    world,
    images,
    groups,
    selected,
    history,
    events,
    selectionIds,
    parentOf,
    updateHover,
    requestRender,
  } = ctx;
  // Replaces the clipboard with copies of the selection, in z-order.
  const copySelected = () => {
    for (const item of clipboard) item.destroy();
    clipboard = images
      .filter((image) => selected.has(image))
      .map((image) => image.clone());
    clipboardGroups = groupsIn(selectionIds(), groups).map((group) => ({
      ...group,
      layout: group.layout && { ...group.layout },
    }));
    // The texts' letters, in z-order, for other apps; empty without
    // text. Either way it replaces media or text copied earlier in
    // another app, which would win over these items at paste.
    clipboardText = clipboard
      .filter((item) => item instanceof BoardText)
      .map((item) => item.text)
      .join("\n\n");
    navigator.clipboard?.writeText(clipboardText).catch(() => {});
  };
  // Adds clones of `items` moved by `shift` and selects them. Each of
  // `itemGroups`, the groups the items are in that are copied with
  // them, becomes a new group. As in Figma, the clones go where
  // `target` says: in its parent, just below the image `below`, else
  // just above the image `above`, or on top when null. Without it, each
  // clone goes just above its original on the board, in the same group;
  // in a layout group, just below it, so after it in the rows. Returns
  // the clones, not yet committed.
  const placeClones = (
    items: BoardItem[],
    itemGroups: Group[],
    shift: Point,
    target?: {
      parentId: string | null;
      above: BoardItem | null;
      below?: BoardItem;
    },
  ) => {
    const newIds = new Map(
      itemGroups.map((group) => [group.id, crypto.randomUUID()]),
    );
    // Where a clone goes, for its original's parent.
    const cloneParent = (id: string | null) =>
      (id !== null && newIds.get(id)) || (target ? target.parentId : id);
    for (const { id, parentId, name, opacity, layout, style } of itemGroups) {
      const newId = newIds.get(id)!;
      groups.set(newId, {
        id: newId,
        parentId: cloneParent(parentId),
        name,
        opacity,
        layout: layout && { ...layout },
        style,
      });
    }
    const added = items.map((item) => item.clone());
    selected.clear();
    for (const item of added) {
      item.parentId = cloneParent(item.parentId);
      // Copied from another board: undo may need it here.
      if (item instanceof BoardImage && !item.isPending) {
        addAsset(item.asset);
      }
      item.x += shift.x;
      item.y += shift.y;
      // Shows `micro` first while the variant for the zoom loads.
      void item.init();
      // A pending one's isn't the asset: this board has it, or loads
      // it and shows it at the sync after. After `init`, which would
      // draw a badge `setAsset` makes twice.
      if (item instanceof BoardImage && item.isPending) {
        const asset = assetOf(item.asset.id);
        if (typeof asset !== "string") void item.setAsset(asset);
        else item.missing = asset === "missing";
      }
      selected.add(item);
    }
    let order: BoardItem[];
    if (target) {
      const at = target.below
        ? images.indexOf(target.below)
        : target.above
          ? images.indexOf(target.above) + 1
          : images.length;
      order = images.toSpliced(at, 0, ...added);
    } else {
      const cloneOf = new Map(items.map((item, i) => [item, added[i]]));
      // Whether the copied item the image is in, or the image itself,
      // is a child of a layout group.
      const inLayout = (image: BoardItem) => {
        let parent = image.parentId;
        while (parent !== null && newIds.has(parent)) {
          parent = groups.get(parent)!.parentId;
        }
        return parent !== null && !!groups.get(parent)!.layout;
      };
      order = images.flatMap((image) => {
        const clone = cloneOf.get(image);
        if (!clone) return [image];
        return inLayout(image) ? [clone, image] : [image, clone];
      });
    }
    // Keeps each group's images next to each other: a copied group
    // goes just above its original, or `above`'s item.
    images.splice(0, images.length, ...sortByTree(order, groups));
    // Re-adding moves it to the top, so this rebuilds the z-order.
    for (const image of images) world.addChild(image.view);
    updateHover();
    return added;
  };
  // Adds clones of `items` moved by `shift` as one undo step.
  const addClones = (items: BoardItem[], itemGroups: Group[], shift: Point) => {
    history.commit(placeClones(items, itemGroups, shift));
  };
  // Adds clones of `items` and of `itemGroups`, the groups they are in,
  // keeping their layout, centered on `at` (client coordinates), or on
  // the screen when omitted.
  const paste = (items: BoardItem[], itemGroups: Group[], at: Point | null) => {
    const grid = ctx.grid();
    const box = boundsWithFrames(
      items,
      new Map(itemGroups.map((group) => [group.id, group])),
    );
    const rect = host.getBoundingClientRect();
    const screenX = at ? at.x - rect.left : app.screen.width / 2;
    const screenY = at ? at.y - rect.top : app.screen.height / 2;
    const shift = {
      x: (screenX - world.x) / world.scale.x - (box.left + box.right) / 2,
      y: (screenY - world.y) / world.scale.y - (box.top + box.bottom) / 2,
    };
    // Snaps the group as a whole, so its layout stays.
    if (grid.snap) {
      const snap = snapBox(
        {
          left: box.left + shift.x,
          top: box.top + shift.y,
          right: box.right + shift.x,
          bottom: box.bottom + shift.y,
        },
        grid.size,
      );
      shift.x += snap.x;
      shift.y += snap.y;
    }
    // As in Figma: just above the selection's topmost item, in its
    // group, or on top of the board when nothing is selected. In a
    // layout group, after the selected items there in the rows: just
    // below the lowest.
    const topmost = images.findLast((image) => selected.has(image));
    let parentId: string | null = null;
    if (topmost) {
      const units = selectionIds();
      parentId = parentOf(
        [topmost.id, ...ancestorsOf(topmost.parentId, groups)].find((id) =>
          units.has(id),
        )!,
      );
    }
    const below =
      parentId !== null && groups.get(parentId)!.layout
        ? images.find(
            (image) =>
              selected.has(image) &&
              ancestorsOf(image.parentId, groups).includes(parentId),
          )
        : undefined;
    history.commit(
      placeClones(items, itemGroups, shift, {
        parentId,
        above: topmost ?? null,
        below,
      }),
    );
  };
  // Pastes what the system clipboard holds, `files` and `text`, at `at`:
  // media wins, then text (URLs too) unless it is what copying items
  // wrote, then the items copied on a board. False with nothing to
  // paste.
  const pasteClipboard = (files: File[], text: string, at: Point | null) => {
    if (files.length) {
      events.onPasteFiles(files, at ?? undefined);
      return true;
    }
    // Line breaks as a textarea takes them.
    text = text.replace(/\r\n?/g, "\n");
    const isText = text.trim() !== "" && text !== clipboardText;
    if (!isText && !clipboard.length) return false;
    // A drag in progress would commit over it, like undo.
    if (ctx.isPressed()) return true;
    if (isText) void pasteText(text, at);
    else paste(clipboard, clipboardGroups, at);
    return true;
  };
  // Adds `value` as new auto-width text, as `T` would, centered on `at`
  // like pasted items. Cut to the length a text takes, as a textarea
  // cuts it, never between the halves of a character. Placed once its fonts
  // load, so its frame fits them.
  const pasteText = async (value: string, at: Point | null) => {
    let cut = value.slice(0, TEXT_MAX_LENGTH);
    if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
    const text = newText(cut, world);
    await loadFonts(text.fontSize, text, text.text);
    // Things that came on meanwhile would commit over it.
    if (!ctx.signal.aborted && !ctx.isPressed() && !keysBusy()) {
      text.fit();
      paste([text], [], at);
      requestRender();
    }
    text.destroy();
  };
  // Adds copies of the selection down and right of the originals, so
  // they show. By one grid cell when snapping, so the copies stay on the
  // grid.
  const duplicateSelected = () => {
    const grid = ctx.grid();
    const offset = grid.snap ? grid.size * zoomOf(world) : DUPLICATE_OFFSET;
    addClones(
      images.filter((image) => selected.has(image)),
      groupsIn(selectionIds(), groups),
      { x: offset / world.scale.x, y: offset / world.scale.y },
    );
  };
  // Pastes what the system clipboard holds, as Ctrl/⌘ V does, at `at`, or
  // at the pointer when omitted.
  const pasteFromSystem = async (at?: Point) => {
    // As the paste event would get it. The browser may ask first;
    // refused, or not supported, only the board's items paste.
    const files: File[] = [];
    let text = "";
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(isMediaType);
        if (type) {
          const blob = await item.getType(type);
          // The name the paste event gives.
          files.push(new File([blob], `image.${type.split("/")[1]}`, { type }));
        } else if (item.types.includes("text/plain")) {
          text ||= await (await item.getType("text/plain")).text();
        }
      }
    } catch {
      // Only the board's items.
    }
    // Things that came on meanwhile would commit over it.
    if (ctx.signal.aborted || keysBusy()) return;
    pasteClipboard(files, text, at ?? pointer());
    requestRender();
  };
  return {
    copySelected,
    placeClones,
    pasteClipboard,
    pasteFromSystem,
    duplicateSelected,
  };
}

export type Clipboard = ReturnType<typeof setupClipboard>;
