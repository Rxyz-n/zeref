import * as Y from "yjs";

import { DEFAULT_GRID, type GridConfig } from "@/lib/grid";

import { whenIdle } from "./cleanup";
import { db } from "./db";

// Origins of updates that are not this tab's own changes, so not written
// or sent again.
const LOADED = Symbol("loaded");
const REMOTE = Symbol("remote");

type Message =
  // A change made in another tab.
  | { type: "update"; update: Uint8Array }
  // A tab that just opened the board asks for what it doesn't have.
  | { type: "sync"; stateVector: Uint8Array };

export interface BoardDoc {
  doc: Y.Doc;
  // Writes what is still pending, then stops syncing.
  close(): Promise<void>;
}

// The board's items: id to the item's fields (see canvas/history.ts).
// Groups are items too, with type "group".
export function boardItems(doc: Y.Doc) {
  return doc.getMap<Y.Map<unknown>>("items");
}

// The board's items but groups: images and videos.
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
// Version 2 added groups; a doc is marked so once it has one, so boards
// without groups still open on an older app.
export const DOC_VERSION = 2;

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

// A settings key per field, so edits of different fields in two tabs both
// keep.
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
// docs/IN-PROGRESS.md, "Giảm kích thước ảnh khi thêm"). Saved when the board
// is created. Missing means off.
export const DOWNSCALE_IMAGES_KEY = "downscaleImages";

export function boardDownscaleImages(doc: Y.Doc) {
  return boardSettings(doc).get(DOWNSCALE_IMAGES_KEY) === true;
}

// The board's name: kept in the doc, so it syncs. `BoardMeta.name` is a
// copy for the home page, written with each change to the doc.
export function boardName(doc: Y.Doc) {
  return (
    (boardSettings(doc).get("name") as string | undefined) ?? DEFAULT_BOARD_NAME
  );
}

// Opens the board's Y.Doc, or resolves to null when there is no such board.
// Every change made on it is written to IndexedDB at once (changes coming
// in while a write runs go in the next) and sent to the other tabs that
// have the board open, which apply it to their own doc. A failed write is
// tried again on the next change: `onSaveFailedChange` fires with true on
// each failure, then once with false when a write succeeds again.
// `onMissing` fires when a write finds the board gone: deleted in another
// tab, or the site's data cleared. Changes from other tabs rewrite `name`,
// `itemCount` and `refs` here too: that tab may have written them before it
// had this tab's changes.
export async function openBoardDoc(
  boardId: string,
  onSaveFailedChange: (failed: boolean) => void,
  onMissing: () => void,
): Promise<BoardDoc | null> {
  // A cleanup running could take assets the board is about to use.
  await whenIdle();
  if (!(await db.boards.get(boardId))) return null;
  const doc = new Y.Doc();
  const channel = new BroadcastChannel(`zeref:board:${boardId}`);
  channel.onmessage = (e: MessageEvent<Message>) => {
    const message = e.data;
    if (message.type === "update") {
      Y.applyUpdate(doc, message.update, REMOTE);
    } else {
      channel.postMessage({
        type: "update",
        update: Y.encodeStateAsUpdate(doc, message.stateVector),
      } satisfies Message);
    }
  };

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
  // Changes other tabs have made but not written yet.
  channel.postMessage({
    type: "sync",
    stateVector: Y.encodeStateVector(doc),
  } satisfies Message);

  let pending: Uint8Array[] = [];
  // Whether a change from another tab came in since `itemCount` and `refs`
  // were last written.
  let metaStale = false;
  let writing: Promise<void> | null = null;
  let failed = false;
  const write = async () => {
    while (pending.length || metaStale) {
      const updates = pending;
      pending = [];
      metaStale = false;
      try {
        const found = await db.transaction(
          "rw",
          db.boards,
          db.boardUpdates,
          async () => {
            if (!(await db.boards.get(boardId))) return false;
            const meta = {
              name: boardName(doc),
              itemCount: boardMedia(doc).length,
              refs: boardRefs(doc),
            };
            if (!updates.length) {
              await db.boards.update(boardId, meta);
              return true;
            }
            await db.boardUpdates.add({
              boardId,
              update:
                updates.length === 1 ? updates[0] : Y.mergeUpdates(updates),
            });
            await db.boards.update(boardId, { ...meta, updatedAt: Date.now() });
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
        metaStale = true;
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
    if (origin === LOADED) return;
    if (origin === REMOTE) metaStale = true;
    else {
      channel.postMessage({ type: "update", update } satisfies Message);
      pending.push(update);
    }
    if (writing) return;
    writing = write();
  });

  return {
    doc,
    close: async () => {
      await writing;
      channel.close();
      doc.destroy();
    },
  };
}
