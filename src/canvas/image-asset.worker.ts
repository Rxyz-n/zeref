// Builds image assets off the main thread: resizing to the variants blocks
// the thread it runs on for a few hundred ms on large photos. See
// import-asset.ts.

import { createImageAsset, type ImageAsset } from "./image-asset";

export interface ImageAssetRequest {
  job: number;
  source: Blob;
  id: string;
  maxTextureSide: number;
  downscale: boolean;
}

export type ImageAssetResponse =
  | {
      job: number;
      asset: ImageAsset;
      // The file that replaces `source`, when it was scaled down.
      file?: Blob;
      // Whether `asset.blobs.display` is the file: posting copies blobs, so
      // the caller can't tell by comparing them.
      displayIsFile: boolean;
      // Whether `asset.blobs.medium` is `asset.blobs.display`, as above.
      mediumIsDisplay: boolean;
    }
  | { job: number; error: { name: string; message: string } };

self.onmessage = async ({ data }: MessageEvent<ImageAssetRequest>) => {
  const { job, source, id, maxTextureSide, downscale } = data;
  try {
    const { asset, file } = await createImageAsset(
      source,
      id,
      maxTextureSide,
      downscale,
    );
    self.postMessage({
      job,
      asset,
      file: file === source ? undefined : file,
      displayIsFile: asset.blobs.display === file,
      mediumIsDisplay: asset.blobs.medium === asset.blobs.display,
    } satisfies ImageAssetResponse);
  } catch (error) {
    // Name and message only: an error that can't be cloned would make
    // postMessage throw, and the job would never answer.
    const { name, message } =
      error instanceof Error ? error : new Error(String(error));
    self.postMessage({
      job,
      error: { name, message },
    } satisfies ImageAssetResponse);
  }
};
