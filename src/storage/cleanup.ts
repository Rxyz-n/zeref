// Removes stored assets and still frames nothing uses any more (docs/DONE.md,
// "Dọn asset"). What uses them: the boards' items, as `BoardMeta.refs`, and
// what tabs hold only in memory (clipboard, undo and redo). A tab can't see
// another's memory, so cleanups run only while one tab is open. Full scans
// also remove the contents, view and thumbnail of boards that are gone.

import { db } from "./db";

// Held shared by every open tab, for as long as it is open.
const APP_LOCK = "zeref:app";
// Held while cleaning up, so no tab opens meanwhile.
const CLEANUP_LOCK = "zeref:cleanup";

// Refs (see `itemRefs` in board-doc.ts) this tab holds only in memory.
const holders = new Set<() => Iterable<string>>();
// Whether this tab holds APP_LOCK.
let joined = false;
// Cleanups run one after another; this settles when the last one has.
let queue: Promise<void> = Promise.resolve();

// Keeps what `get` returns from being cleaned up, until the returned
// function is called. `get` is called inside a transaction: it must not
// await.
export function holdRefs(get: () => Iterable<string>) {
  holders.add(get);
  return () => void holders.delete(get);
}

// Settles once the cleanups started so far have run. Wait for it before
// picking up a stored asset, which one of them could be removing.
export function whenIdle() {
  return queue;
}

// Cleans up when no other tab is open, then holds APP_LOCK until the tab
// closes. Call once, when the app starts: then this tab holds nothing in
// memory yet.
export function joinApp() {
  if (!navigator.locks) return;
  enqueue(() =>
    navigator.locks.request(CLEANUP_LOCK, async () => {
      try {
        if ((await openTabs()) === 0) await removeUnused();
      } finally {
        await new Promise<void>((granted) => {
          void navigator.locks.request(APP_LOCK, { mode: "shared" }, () => {
            joined = true;
            granted();
            return new Promise<never>(() => {});
          });
        });
      }
    }),
  );
}

// Removes every asset and still frame nothing uses, once `after` settles,
// if this is the only tab open.
export function cleanUpAssets(after?: Promise<unknown>) {
  whileAlone(removeUnused, after);
}

// Removes the stored variants of the still frame `<assetId>@<position>`
// that an item of `boardId` just stopped using, unless something else uses
// it. That board's own items count only as held in memory: its stored refs
// may not be written yet.
export function removeStill(
  boardId: string,
  assetId: string,
  position: number,
) {
  const ref = `${assetId}@${position}`;
  whileAlone(() =>
    db.transaction("rw", db.boards, db.blobs, async () => {
      if (heldRefs().has(ref)) return;
      const users = await db.boards
        .where("refs")
        .equals(ref)
        .filter((board) => board.id !== boardId)
        .count();
      if (users) return;
      await db.blobs.where("key").startsWith(`${ref}:`).delete();
    }),
  );
}

function enqueue(task: () => Promise<unknown>) {
  queue = queue.then(task).then(
    () => {},
    (error) => console.error(error),
  );
}

// Runs `task` after the cleanups before it and `after`, if this is the
// only tab open.
function whileAlone(task: () => Promise<unknown>, after?: Promise<unknown>) {
  if (!navigator.locks) return;
  enqueue(async () => {
    await after;
    await navigator.locks.request(CLEANUP_LOCK, async () => {
      if (joined && (await openTabs()) === 1) await task();
    });
  });
}

// Number of tabs holding APP_LOCK, this one included.
async function openTabs() {
  const { held = [] } = await navigator.locks.query();
  return held.filter((lock) => lock.name === APP_LOCK).length;
}

function heldRefs() {
  const refs = new Set<string>();
  for (const get of holders) {
    for (const ref of get()) refs.add(ref);
  }
  return refs;
}

async function removeUnused() {
  await db.transaction(
    "rw",
    [db.boards, db.boardUpdates, db.views, db.assets, db.blobs],
    async () => {
      const used = heldRefs();
      for (const ref of await db.boards.orderBy("refs").uniqueKeys()) {
        used.add(ref as string);
      }
      const assetIds = await db.assets.toCollection().primaryKeys();
      await db.assets.bulkDelete(assetIds.filter((id) => !used.has(id)));
      // `deleteBoard` removes a board's rows with it, but a board can go some
      // other way (by hand in DevTools, for one), leaving them behind.
      const boardIds = new Set(await db.boards.toCollection().primaryKeys());
      await db.boardUpdates
        .where("boardId")
        .noneOf([...boardIds])
        .delete();
      const viewIds = await db.views.toCollection().primaryKeys();
      await db.views.bulkDelete(viewIds.filter((id) => !boardIds.has(id)));
      // Keys are `<ref>:<variant>`, and `board:<id>:thumb`.
      const keys = await db.blobs.toCollection().primaryKeys();
      await db.blobs.bulkDelete(
        keys.filter((key) => {
          const owner = key.slice(0, key.lastIndexOf(":"));
          return owner.startsWith("board:")
            ? !boardIds.has(owner.slice("board:".length))
            : !used.has(owner);
        }),
      );
    },
  );
}
