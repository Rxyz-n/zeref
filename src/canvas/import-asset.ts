import { hashFile, loadAsset, saveAsset } from "@/storage/assets";
import { whenIdle } from "@/storage/cleanup";

import { createVideoAsset, VARIANT_SIDE, type ImageAsset } from "./image-asset";
import type {
  ImageAssetRequest,
  ImageAssetResponse,
} from "./image-asset.worker";

// The asset of a dropped, pasted or downloaded file: the stored one with the
// same contents, or a new one, stored before this resolves. With
// `downscale`, a large still image is stored scaled down, under the hash of
// the scaled file (see `createImageAsset`).
export async function importAsset(
  file: Blob,
  maxTextureSide: number,
  downscale: boolean,
) {
  const id = await hashFile(file);
  const stored = await findAsset(id);
  // A large image stored as added, by a board that doesn't scale down: this
  // one gets its own, scaled down.
  const keepsLarge =
    stored?.kind === "image" &&
    Math.max(stored.width, stored.height) > VARIANT_SIDE.display;
  if (stored && !(downscale && keepsLarge)) return stored;
  if (file.type.startsWith("video/")) {
    const asset = await createVideoAsset(file, id, maxTextureSide);
    await saveAsset(asset, file);
    return asset;
  }
  const { asset, file: kept } = await createImageAssetInWorker(
    file,
    id,
    maxTextureSide,
    downscale,
  );
  if (kept !== file) {
    asset.id = await hashFile(kept);
    const scaled = await findAsset(asset.id);
    if (scaled) return scaled;
  }
  await saveAsset(asset, kept);
  return asset;
}

// The stored asset `id`, if any, read once no cleanup could be removing it.
async function findAsset(id: string) {
  await whenIdle();
  return loadAsset(id);
}

// One worker for the app, started on first use, and again after it fails.
let worker: Worker | undefined;
let nextJob = 0;
const jobs = new Map<
  number,
  {
    source: Blob;
    resolve: (result: { asset: ImageAsset; file: Blob }) => void;
    reject: (error: unknown) => void;
  }
>();

function createImageAssetInWorker(
  source: Blob,
  id: string,
  maxTextureSide: number,
  downscale: boolean,
) {
  if (!worker) {
    worker = new Worker(new URL("./image-asset.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = ({ data }: MessageEvent<ImageAssetResponse>) => {
      const job = jobs.get(data.job)!;
      jobs.delete(data.job);
      if ("asset" in data) {
        const file = data.file ?? job.source;
        // So `saveAsset` stores the file once, and `medium` not at all.
        if (data.displayIsFile) data.asset.blobs.display = file;
        if (data.mediumIsDisplay) {
          data.asset.blobs.medium = data.asset.blobs.display;
        }
        job.resolve({ asset: data.asset, file });
      } else {
        job.reject(
          Object.assign(new Error(data.error.message), {
            name: data.error.name,
          }),
        );
      }
    };
    // The worker didn't load (e.g. its file is gone after a deploy), threw
    // outside a job, or sent what can't be read: no job may answer, so all
    // fail rather than wait forever.
    const fail = (event: Event) => {
      worker?.terminate();
      worker = undefined;
      const error = new Error("Image worker failed", { cause: event });
      for (const job of jobs.values()) job.reject(error);
      jobs.clear();
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
  }
  const job = nextJob++;
  return new Promise<{ asset: ImageAsset; file: Blob }>((resolve, reject) => {
    jobs.set(job, { source, resolve, reject });
    worker!.postMessage({
      job,
      source,
      id,
      maxTextureSide,
      downscale,
    } satisfies ImageAssetRequest);
  });
}
