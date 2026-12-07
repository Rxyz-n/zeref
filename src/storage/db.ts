// IndexedDB schema (docs/PLAN.md, "Dữ liệu và lưu trữ"). Boards are Y.Docs
// stored as their updates; images are assets keyed by the file's hash,
// shared by every board.

import Dexie, { type EntityTable } from "dexie";
import * as Y from "yjs";

import type { Camera } from "@/canvas/viewport";
import type { GridConfig } from "@/lib/grid";

import { boardRefs, boardSettings } from "./board-doc";

// Light row for the home page's list.
export interface BoardMeta {
  id: string;
  // Copy of the name in the board's doc (see `boardName`), written with
  // each change to the doc. Not written anywhere else.
  name: string;
  createdAt: number;
  updatedAt: number;
  itemCount: number;
  // What the board's items use (see `boardRefs`), so finding unused assets
  // doesn't open every board.
  refs: string[];
  // When the thumbnail (blob `board:<id>:thumb`) was last made.
  thumbUpdatedAt?: number;
}

// One Y.Doc update of a board; the board is all of them merged. Merged into
// one when the board opens.
export interface BoardUpdate {
  seq?: number;
  boardId: string;
  update: Uint8Array;
}

// How the board was last viewed on this device: not synced. Apart from
// BoardMeta, so panning doesn't refresh the home page's list.
export interface BoardView {
  id: string;
  camera?: Camera;
  // Showing the grid and snapping to it; the grid's look is in the doc.
  grid?: Pick<GridConfig, "visible" | "snap">;
}

export interface AssetMeta {
  // SHA-256 of the file, hex.
  id: string;
  kind: "image" | "animated" | "video";
  width: number;
  height: number;
  // Videos only, in seconds.
  duration?: number;
  // Animated images only.
  frameCount?: number;
  mime: string;
  size: number;
  // False when the file itself is the `display` variant: it is then stored
  // once, as `original`.
  hasDisplay: boolean;
  createdAt: number;
}

export interface StoredBlob {
  key: string;
  blob: Blob;
}

export const db = new Dexie("zeref") as Dexie & {
  boards: EntityTable<BoardMeta, "id">;
  boardUpdates: EntityTable<BoardUpdate, "seq">;
  views: EntityTable<BoardView, "id">;
  assets: EntityTable<AssetMeta, "id">;
  blobs: EntityTable<StoredBlob, "key">;
};

db.version(1).stores({
  boards: "id, createdAt, updatedAt",
  boardUpdates: "++seq, boardId",
  views: "id",
  assets: "id",
  blobs: "key",
});

db.version(2)
  .stores({ boards: "id, createdAt, updatedAt, *refs" })
  .upgrade(async (tx) => {
    const boards = tx.table<BoardMeta, string>("boards");
    const updates = tx.table<BoardUpdate, number>("boardUpdates");
    for (const id of await boards.toCollection().primaryKeys()) {
      const doc = new Y.Doc();
      for (const row of await updates.where("boardId").equals(id).toArray()) {
        Y.applyUpdate(doc, row.update);
      }
      await boards.update(id, { refs: boardRefs(doc) });
      doc.destroy();
    }
  });

// The name moved into the board's doc, so it syncs.
db.version(3)
  .stores({})
  .upgrade(async (tx) => {
    const boards = tx.table<BoardMeta, string>("boards");
    const updates = tx.table<BoardUpdate, number>("boardUpdates");
    for (const board of await boards.toArray()) {
      const doc = new Y.Doc();
      boardSettings(doc).set("name", board.name);
      await updates.add({
        boardId: board.id,
        update: Y.encodeStateAsUpdate(doc),
      });
      doc.destroy();
    }
  });
