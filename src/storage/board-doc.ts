import * as Y from "yjs";

import { DEFAULT_GRID, type GridConfig } from "@/lib/grid";

import { whenIdle } from "./cleanup";
import { db } from "./db";

// Origin of the stored updates the doc is loaded from, so not written again.
const LOADED = Symbol("loaded");
// Ms a tab opening a board waits for the tab that has it open to leave,
// before taking the board from it.
const LEAVE_TIMEOUT = 3000;

export interface BoardDoc {
  doc: Y.Doc;
  // Writes what is still pending, then lets another tab open the board.
  close(): Promise<void>;
}

// The board's items: id to the item's fields (see canvas/history.ts).
// Groups are items too, with type "group".
export function boardItems(doc: Y.Doc) {
  return doc.getMap<Y.Map<unknown>>("items");
}

// The board's items but groups: images, videos and text.
export function boardMedia(doc: Y.Doc) {
  return [...boardItems(doc).values()].filter(
    (item) => item.get("type") !== "group",
  );
}

// What an item stopped at `position` uses: its asset, and the stored
// variants of that frame unless it is the first (keyed as in assets.ts).
export function itemRefs(assetId: string, position: number) {
  return position > 0 ? [assetId, `${assetId}@${position}`] : [assetId];
}

// What the board's items use, as `itemRefs`: stored as `BoardMeta.refs`.
export function boardRefs(doc: Y.Doc) {
  const refs = new Set<string>();
  for (const item of boardMedia(doc)) {
    // Text uses no asset.
    if (item.get("type") === "text") continue;
    const assetId = item.get("assetId") as string;
    for (const ref of itemRefs(assetId, item.get("position") as number)) {
      refs.add(ref);
    }
  }
  return [...refs];
}

// Board settings that are not items, such as the grid and the name.
export function boardSettings(doc: Y.Doc) {
  return doc.getMap<unknown>("settings");
}

// Version of the doc's fields this app reads and writes. A doc without one
// is version 1. Raise it with a migration when the fields change. Docs from
// a newer app are not opened: this one could misread them. Edits from a
// device still on an older app can arrive after a migration ran, so a
// migration runs on every open and handles old fields wherever they are.
// Version 2 added groups, version 3 text; a doc is marked so once it has
// one, so boards without them still open on an older app.
export const DOC_VERSION = 3;

export function docVersion(doc: Y.Doc) {
  return (boardSettings(doc).get("version") as number | undefined) ?? 1;
}

// Marks the doc as needing an app of at least `version` to open.
export function requireDocVersion(doc: Y.Doc, version: number) {
  if (docVersion(doc) < version) boardSettings(doc).set("version", version);
}

// The grid's look, saved with the board. Showing the grid and snapping to
// it are each device's own (see `BoardView`).
export type GridStyle = Pick<
  GridConfig,
  "size" | "majorEvery" | "color" | "opacity"
>;

// A settings key per field, so edits of different fields on two devices
// both keep once boards sync (see docs/TODO.md, "Cloud storage").
const GRID_KEYS = {
  size: "gridSize",
  majorEvery: "gridMajorEvery",
  color: "gridColor",
  opacity: "gridOpacity",
} as const;

export function boardGrid(doc: Y.Doc): GridStyle {
  const settings = boardSettings(doc);
  // Before it had a key per field, the whole grid was one object.
  const old = settings.get("grid") as Partial<GridConfig> | undefined;
  const read = <K extends keyof GridStyle>(field: K) =>
    (settings.get(GRID_KEYS[field]) as GridStyle[K] | undefined) ??
    old?.[field] ??
    DEFAULT_GRID[field];
  return {
    size: read("size"),
    majorEvery: read("majorEvery"),
    color: read("color"),
    opacity: read("opacity"),
  };
}

// Writes the fields of `grid` that differ from the doc's, if any.
export function setBoardGrid(doc: Y.Doc, grid: GridStyle) {
  const current = boardGrid(doc);
  const changed = (Object.keys(GRID_KEYS) as (keyof GridStyle)[]).filter(
    (field) => grid[field] !== current[field],
  );
  if (!changed.length) return;
  const settings = boardSettings(doc);
  doc.transact(() => {
    for (const field of changed) settings.set(GRID_KEYS[field], grid[field]);
  });
}

// Board data, not UI text, so the same in every language.
export const DEFAULT_BOARD_NAME = "Untitled";
// Longest name the name fields take.
export const BOARD_NAME_MAX = 255;

// Settings key of whether images added to the board are scaled down (see
// docs/IN-PROGRESS.md, "Giảm kích thước ảnh khi thêm"). Set when the board
// is created and in the home page's edit dialog. Missing means off.
export const DOWNSCALE_IMAGES_KEY = "downscaleImages";

export function boardDownscaleImages(doc: Y.Doc) {
  return boardSettings(doc).get(DOWNSCALE_IMAGES_KEY) === true;
}

// The board's name: kept in the doc, so it goes with the board.
// `BoardMeta.name` is a copy for the home page, written with each change to
// the doc.
export function boardName(doc: Y.Doc) {
  return (
    (boardSettings(doc).get("name") as string | undefined) ?? DEFAULT_BOARD_NAME
  );
}

// Holds the lock of the board open in this tab, so no other tab opens it
// meanwhile: a board is edited in one tab only (see docs/IN-PROGRESS.md,
// "Mỗi board mở ở một tab"). Waits for the tab holding it to leave, then
// takes it when that tab doesn't (frozen or hung). Resolves to the function
// that releases it. `onLost` fires when another tab takes it.
async function lockBoard(name: string, onLost: () => void) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const take = (options: LockOptions) =>
    new Promise<boolean>((resolve) => {
      let granted = false;
      navigator.locks
        .request(name, options, () => {
          granted = true;
          resolve(true);
          return held;
        })
        .catch(() => {
          if (granted) onLost();
          else resolve(false);
        });
    });
  if (!(await take({ signal: AbortSignal.timeout(LEAVE_TIMEOUT) }))) {
    await take({ steal: true });
  }
  return release;
}

// Opens the board's Y.Doc, or resolves to null when there is no such board.
// Another tab that has the board open is asked to leave first, and
// `onTakenOver` fires here when another tab opens it: this tab should leave
// it. Every change made on it is written to IndexedDB at once (changes
// coming in while a write runs go in the next). A failed write is tried
// again on the next change: `onSaveFailedChange` fires with true on each
// failure, then once with false when a write succeeds again. `onMissing`
// fires when a write finds the board gone: deleted in another tab, or the
// site's data cleared.
export async function openBoardDoc(
  boardId: string,
  onSaveFailedChange: (failed: boolean) => void,
  onMissing: () => void,
  onTakenOver: () => void,
): Promise<BoardDoc | null> {
  // Whether another tab took the board without waiting for this one's
  // writes: whatever this tab still writes could undo that tab's changes.
  let lost = false;
  let channel: BroadcastChannel | null = null;
  let unlock = () => {};
  // Without Web Locks, a board can be open in two tabs.
  if (navigator.locks) {
    const name = `zeref:board:${boardId}`;
    channel = new BroadcastChannel(name);
    channel.postMessage("leave");
    channel.onmessage = () => onTakenOver();
    unlock = await lockBoard(name, () => {
      lost = true;
      onTakenOver();
    });
  }
  // A cleanup running could take assets the board is about to use.
  await whenIdle();
  if (!(await db.boards.get(boardId))) {
    channel?.close();
    unlock();
    return null;
  }
  const doc = new Y.Doc();

  // Merges the stored updates into one, so the board opens from a single
  // row next time.
  const stored = await db.transaction("rw", db.boardUpdates, async () => {
    const rows = await db.boardUpdates
      .where("boardId")
      .equals(boardId)
      .toArray();
    if (rows.length <= 1) return rows[0]?.update;
    const merged = Y.mergeUpdates(rows.map((row) => row.update));
    await db.boardUpdates.bulkDelete(rows.map((row) => row.seq!));
    await db.boardUpdates.add({ boardId, update: merged });
    return merged;
  });
  if (stored) Y.applyUpdate(doc, stored, LOADED);

  let pending: Uint8Array[] = [];
  let writing: Promise<void> | null = null;
  let failed = false;
  const write = async () => {
    while (pending.length && !lost) {
      const updates = pending;
      pending = [];
      try {
        const found = await db.transaction(
          "rw",
          db.boards,
          db.boardUpdates,
          async () => {
            if (!(await db.boards.get(boardId))) return false;
            await db.boardUpdates.add({
              boardId,
              update:
                updates.length === 1 ? updates[0] : Y.mergeUpdates(updates),
            });
            await db.boards.update(boardId, {
              name: boardName(doc),
              itemCount: boardMedia(doc).length,
              refs: boardRefs(doc),
              updatedAt: Date.now(),
            });
            return true;
          },
        );
        if (!found) {
          writing = null;
          onMissing();
          return;
        }
      } catch (error) {
        // Kept for the next change to retry: a later update without this
        // one would not load.
        pending.unshift(...updates);
        console.error(error);
        writing = null;
        failed = true;
        onSaveFailedChange(true);
        return;
      }
    }
    writing = null;
    if (failed) {
      failed = false;
      onSaveFailedChange(false);
    }
  };
  doc.on("update", (update: Uint8Array, origin: unknown) => {
    if (origin === LOADED || lost) return;
    pending.push(update);
    if (writing) return;
    writing = write();
  });

  return {
    doc,
    close: async () => {
      // A tab opening the board now waits for the lock instead.
      channel?.close();
      await writing;
      doc.destroy();
      unlock();
    },
  };
}
