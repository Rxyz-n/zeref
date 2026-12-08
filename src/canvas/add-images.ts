import type { Container } from "pixi.js";
import type * as Y from "yjs";

import { withMediaType } from "@/lib/dom";
import { AppError, isQuotaError } from "@/lib/error";
import { boardDownscaleImages } from "@/storage/board-doc";

import type { BoardContext } from "./board-context";
import { BoardImage } from "./board-image";
import { snapBox } from "./grid";
import type { ImageAsset } from "./image-asset";
import { importAsset } from "./import-asset";
import type { BoardCanvas } from "./types";

// Files `addImages` decodes at once. Each holds a full-size bitmap while it
// decodes (a 6000 × 4000 photo is ~96 MB), so one at a time on phones.
const ADD_CONCURRENCY = matchMedia("(pointer: coarse)").matches
  ? 1
  : Math.min(
      4,
      Math.max(2, Math.floor((navigator.hardwareConcurrency || 4) / 2)),
    );

// Adding files as images, as BoardCanvas's `addImages` does.
export function setupAddImages(
  ctx: BoardContext,
  doc: Y.Doc,
  // Images added but not on the board yet, while their batch is in
  // progress, and the layer that draws them.
  pending: BoardImage[],
  pendingLayer: Container,
  // Keeps an asset for the board's items.
  addAsset: (asset: ImageAsset) => void,
  // Resolves once no pointer is pressed, or the canvas is gone.
  whenReleased: () => Promise<void>,
  isDisposed: () => boolean,
  // Whether images added now come in black and white.
  grayscale: () => boolean,
  // The GPU's texture limit.
  getMaxTextureSide: () => number,
): BoardCanvas["addImages"] {
  const {
    host,
    app,
    world,
    images,
    history,
    itemTween,
    updateHover,
    requestRender,
  } = ctx;
  return async (files, at, onFileStart, onFileDone, signal) => {
    const maxTextureSide = getMaxTextureSide();
    const downscale = boardDownscaleImages(doc);
    // Where the images go, fixed now: the view may move while they decode.
    const rect = host.getBoundingClientRect();
    const screenX = at ? at.x - rect.left : app.screen.width / 2;
    const screenY = at ? at.y - rect.top : app.screen.height / 2;
    const center = {
      x: (screenX - world.x) / world.scale.x,
      y: (screenY - world.y) / world.scale.y,
    };
    // This batch's images, in the order they got ready.
    const added: BoardImage[] = [];
    // Set when the batch stops early: storage full, or cancelled.
    let stopped = signal?.aborted ?? false;
    // Set once the batch ends; files still decoding then are dropped.
    let ended = false;
    const stop = () => (stopped = true);
    signal?.addEventListener("abort", stop);
    let next = 0;
    // Takes the next file until none is left. A few run at once, so one
    // slow file doesn't hold up the rest.
    const work = async () => {
      while (!stopped && !isDisposed() && next < files.length) {
        const i = next++;
        // Uploads and downloads aren't filtered by type like drops.
        const file = withMediaType(files[i]);
        onFileStart?.(i);
        let image: BoardImage | undefined;
        try {
          const asset = await importAsset(file, maxTextureSide, downscale);
          addAsset(asset);
          image = new BoardImage(
            asset,
            // The file name without its extension.
            file.name.replace(/\.[^.]*$/, ""),
          );
          await image.init();
        } catch (error) {
          image?.destroy();
          if (ended || isDisposed()) return;
          const full = isQuotaError(error);
          if (full) stopped = true;
          onFileDone?.(
            i,
            false,
            full
              ? new AppError("quotaExceeded", 0, { cause: error })
              : error instanceof AppError
                ? error
                : undefined,
          );
          continue;
        }
        if (ended || isDisposed()) {
          image.destroy();
          return;
        }
        // Centered on the point, snapped to the grid when snap is on, and
        // above the images ready before it.
        image.x = center.x;
        image.y = center.y;
        if (ctx.grid().snap) {
          const shift = snapBox(image.bounds(), ctx.grid().size);
          image.x += shift.x;
          image.y += shift.y;
        }
        pendingLayer.addChild(image.view);
        pending.push(image);
        added.push(image);
        onFileDone?.(i, true);
        // It may now hide the hovered image.
        updateHover();
        requestRender();
      }
    };
    const workers = Promise.all(
      Array.from({ length: Math.min(ADD_CONCURRENCY, files.length) }, work),
    );
    // Cancelling ends the batch at once, without waiting for the files
    // still decoding.
    await new Promise<void>((resolve) => {
      void workers.then(() => resolve());
      signal?.addEventListener("abort", () => resolve());
    });
    signal?.removeEventListener("abort", stop);
    // A drag in progress would be recorded halfway into the batch's step.
    await whenReleased();
    ended = true;
    // `destroy` has freed them.
    if (isDisposed()) return 0;
    for (const image of added) {
      pending.splice(pending.indexOf(image), 1);
      image.grayscale = grayscale();
      world.addChild(image.view);
      images.push(image);
    }
    if (!added.length) return 0;
    // One undo step for the whole batch.
    itemTween.finish();
    history.commit(added);
    updateHover();
    requestRender();
    return added.length;
  };
}
