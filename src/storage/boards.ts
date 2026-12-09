import * as Y from "yjs";

import type { Camera } from "@/canvas/viewport";

import { blobStore } from "./blob-store";
import {
  boardDownscaleImages,
  boardMedia,
  boardName,
  boardRefs,
  boardSettings,
  DEFAULT_BOARD_NAME,
  DOWNSCALE_IMAGES_KEY,
  openBoardDoc,
} from "./board-doc";
import { cleanUpAssets } from "./cleanup";
import { db, type BoardView } from "./db";

const thumbKey = (boardId: string) => `board:${boardId}:thumb`;

// Creates an empty board named `name`; resolves to its id. The name goes in
// the board's doc, where it is kept (see boardName), and in its meta;
// `downscaleImages` goes in the doc.
export async function createBoard(
  name = DEFAULT_BOARD_NAME,
  downscaleImages = false,
) {
  const doc = new Y.Doc();
  const settings = boardSettings(doc);
  settings.set("name", name);
  if (downscaleImages) settings.set(DOWNSCALE_IMAGES_KEY, true);
  const id = await addBoard(doc);
  doc.destroy();
  return id;
}

// Stores `doc` as a new board, with its meta; resolves to its id.
export async function addBoard(doc: Y.Doc) {
  const id = crypto.randomUUID();
  const now = Date.now();
  const update = Y.encodeStateAsUpdate(doc);
  await db.transaction("rw", db.boards, db.boardUpdates, async () => {
    await db.boards.add({
      id,
      name: boardName(doc),
      createdAt: now,
      updatedAt: now,
      itemCount: boardMedia(doc).length,
      refs: boardRefs(doc),
    });
    await db.boardUpdates.add({ boardId: id, update });
  });
  return id;
}

// Whether images added to the board are scaled down, read from its stored
// doc without opening it.
export async function loadDownscaleImages(id: string) {
  const doc = await loadStoredDoc(id);
  const downscale = boardDownscaleImages(doc);
  doc.destroy();
  return downscale;
}

// The board's doc as stored, without opening it: no lock, so a tab that
// has it open keeps it. Destroy it when done.
export async function loadStoredDoc(id: string) {
  const rows = await db.boardUpdates.where("boardId").equals(id).toArray();
  const doc = new Y.Doc();
  for (const row of rows) Y.applyUpdate(doc, row.update);
  return doc;
}

// Renames the board and sets whether images added to it are scaled down,
// writing only what changed. Opens its doc as the board page does, so a tab
// that has the board open leaves it first. Does nothing when the board is
// gone; rejects when the change couldn't be written.
export async function editBoard(
  id: string,
  name: string,
  downscaleImages: boolean,
) {
  let failed = false;
  const source = await openBoardDoc(
    id,
    (f) => (failed = f),
    () => {},
    () => {},
  );
  if (!source) return;
  const { doc } = source;
  const settings = boardSettings(doc);
  doc.transact(() => {
    if (name !== boardName(doc)) settings.set("name", name);
    if (downscaleImages === boardDownscaleImages(doc)) return;
    // Missing means off.
    if (downscaleImages) settings.set(DOWNSCALE_IMAGES_KEY, true);
    else settings.delete(DOWNSCALE_IMAGES_KEY);
  });
  await source.close();
  if (failed) throw new Error("Couldn't save the board");
}

// Deletes the board with its contents, view and thumbnail, then cleans up
// the assets nothing uses any more (see cleanup.ts). Its images stay if
// other boards or a tab's clipboard use them.
export async function deleteBoard(id: string) {
  const deleted = db.transaction(
    "rw",
    [db.boards, db.boardUpdates, db.views, db.blobs],
    async () => {
      await db.boards.delete(id);
      await db.boardUpdates.where("boardId").equals(id).delete();
      await db.views.delete(id);
      await blobStore.delete(thumbKey(id));
    },
  );
  cleanUpAssets(deleted);
  await deleted;
}

export function loadView(id: string) {
  return db.views.get(id);
}

export async function saveCamera(id: string, camera: Camera) {
  await db.views.upsert(id, { camera });
}

export async function saveGridView(id: string, grid: BoardView["grid"]) {
  await db.views.upsert(id, { grid });
}

export function loadThumbnail(id: string) {
  return blobStore.get(thumbKey(id));
}

// Null clears it: the board has no items.
export async function saveThumbnail(id: string, thumb: Blob | null) {
  await db.transaction("rw", db.boards, db.blobs, async () => {
    // Deleted meanwhile.
    if (!(await db.boards.get(id))) return;
    if (thumb) await blobStore.put(thumbKey(id), thumb);
    else await blobStore.delete(thumbKey(id));
    await db.boards.update(id, { thumbUpdatedAt: Date.now() });
  });
}
