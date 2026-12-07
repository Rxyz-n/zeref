import { db } from "./db";

// Bytes the app's data takes, by what it is. Counted from the rows each
// time, not kept: blobs read from IndexedDB are handles, so reading their
// size doesn't load them.
export interface StorageParts {
  // Assets and still frames some board's items use.
  assetsInUse: number;
  // Assets and still frames no board uses, which a cleanup would remove.
  // Some may still be held in another tab's clipboard or undo.
  assetsUnused: number;
  // Boards' docs and thumbnails.
  boards: number;
}

export function measureStorage() {
  return db.transaction("r", db.boards, db.boardUpdates, db.blobs, async () => {
    const used = new Set<string>();
    for (const ref of await db.boards.orderBy("refs").uniqueKeys()) {
      used.add(ref as string);
    }
    const parts: StorageParts = {
      assetsInUse: 0,
      assetsUnused: 0,
      boards: 0,
    };
    // Keys are `<ref>:<variant>`, and `board:<id>:thumb` (see blob-store.ts).
    await db.blobs.each(({ key, blob }) => {
      if (key.startsWith("board:")) parts.boards += blob.size;
      else if (used.has(key.slice(0, key.lastIndexOf(":")))) {
        parts.assetsInUse += blob.size;
      } else parts.assetsUnused += blob.size;
    });
    await db.boardUpdates.each(({ update }) => {
      parts.boards += update.byteLength;
    });
    return parts;
  });
}
