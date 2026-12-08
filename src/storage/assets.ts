import { createSHA256 } from "hash-wasm";

import { VARIANTS, type ImageAsset, type Variant } from "@/canvas/image-asset";

import { blobStore } from "./blob-store";
import { db } from "./db";

// Files above this are hashed in chunks, not read into memory whole.
const STREAM_HASH_SIZE = 100 * 1024 * 1024;

// SHA-256 of the file, hex: the asset's id.
export async function hashFile(file: Blob) {
  if (file.size <= STREAM_HASH_SIZE) {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      await file.arrayBuffer(),
    );
    return [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
  const hasher = await createSHA256();
  const reader = file.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    hasher.update(value);
  }
  return hasher.digest("hex");
}

// Stores the asset and the file it was made from, unless it is stored
// already. Meta and blobs go in one transaction.
export async function saveAsset(asset: ImageAsset, source: Blob) {
  await db.transaction("rw", db.assets, db.blobs, async () => {
    if (await db.assets.get(asset.id)) return;
    const hasDisplay = asset.blobs.display !== source;
    await db.assets.add({
      id: asset.id,
      kind: asset.kind,
      width: asset.width,
      height: asset.height,
      duration: asset.duration,
      frameCount: asset.frameCount,
      mime: source.type,
      size: source.size,
      hasDisplay,
      createdAt: Date.now(),
    });
    await blobStore.put(`${asset.id}:original`, source);
    for (const variant of VARIANTS) {
      if (variant === "display" && !hasDisplay) continue;
      if (variant === "medium" && asset.blobs.medium === asset.blobs.display) {
        continue;
      }
      await blobStore.put(`${asset.id}:${variant}`, asset.blobs[variant]);
    }
  });
}

// The stored asset, or undefined when there is none. Blobs read from
// IndexedDB are handles: their bytes load only when decoded.
export async function loadAsset(id: string): Promise<ImageAsset | undefined> {
  return db.transaction("r", db.assets, db.blobs, async () => {
    const meta = await db.assets.get(id);
    if (!meta) return undefined;
    const original = await blobStore.get(`${id}:original`);
    const blobs: Partial<Record<Variant, Blob>> = {};
    for (const variant of VARIANTS) {
      blobs[variant] =
        variant === "display" && !meta.hasDisplay
          ? original
          : await blobStore.get(`${id}:${variant}`);
    }
    // Not stored when it is `display` (see VARIANT_SIDE).
    blobs.medium ??= blobs.display;
    if (!original || VARIANTS.some((variant) => !blobs[variant])) {
      return undefined;
    }
    return {
      id,
      kind: meta.kind,
      width: meta.width,
      height: meta.height,
      blobs: blobs as Record<Variant, Blob>,
      original: meta.kind === "image" ? undefined : original,
      frameCount: meta.frameCount,
      duration: meta.duration,
    };
  });
}

const posterKey = (assetId: string, position: number, variant: Variant) =>
  `${assetId}@${position}:${variant}`;

// The variants of a GIF's or video's frame at `position` (frame index or
// seconds), shown while stopped there. Keyed by asset and position, so
// copies and other boards stopped on the same frame share them.
export async function savePoster(
  assetId: string,
  position: number,
  blobs: Record<Variant, Blob>,
) {
  await db.transaction("rw", db.blobs, async () => {
    for (const variant of VARIANTS) {
      if (variant === "medium" && blobs.medium === blobs.display) continue;
      await blobStore.put(
        posterKey(assetId, position, variant),
        blobs[variant],
      );
    }
  });
}

export async function loadPoster(
  assetId: string,
  position: number,
): Promise<Record<Variant, Blob> | undefined> {
  const blobs = await Promise.all(
    VARIANTS.map((variant) =>
      blobStore.get(posterKey(assetId, position, variant)),
    ),
  );
  const poster = Object.fromEntries(
    VARIANTS.map((variant, i) => [variant, blobs[i]]),
  ) as Partial<Record<Variant, Blob>>;
  // Not stored when it is `display`, as in `loadAsset`.
  poster.medium ??= poster.display;
  if (VARIANTS.some((variant) => !poster[variant])) return undefined;
  return poster as Record<Variant, Blob>;
}
