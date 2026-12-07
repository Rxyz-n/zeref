import { db } from "./db";

// Every blob goes through this, so it can move to OPFS later without
// touching the rest (docs/PLAN.md, "Lưu ảnh"). Keys:
// - `<asset id>:<variant>` and `<asset id>:original`
// - `<asset id>@<position>:<variant>`: a GIF's or video's frame at
//   `position` (frame index or seconds), shown while stopped there
// - `board:<board id>:thumb`
export interface BlobStore {
  put(key: string, blob: Blob): Promise<void>;
  get(key: string): Promise<Blob | undefined>;
  has(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
}

// Joins a Dexie transaction on `db.blobs` when called inside one.
export const blobStore: BlobStore = {
  put: async (key, blob) => {
    await db.blobs.put({ key, blob });
  },
  get: async (key) => (await db.blobs.get(key))?.blob,
  has: async (key) => (await db.blobs.where("key").equals(key).count()) > 0,
  delete: (key) => db.blobs.delete(key),
};
