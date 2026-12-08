// The upload pipeline in docs/PLAN.md, "Lưu ảnh": builds the image variants.
// Images are built in a worker, videos on the main thread for <video> (see
// import-asset.ts). Loaded by the worker too, so nothing here may touch
// storage or the DOM at load.

import { AppError } from "@/lib/error";

export const VARIANTS = ["micro", "thumb", "medium", "display"] as const;
export type Variant = (typeof VARIANTS)[number];

// Long side in px. `display` is capped at runtime by the GPU texture limit.
// `medium` is the `display` blob itself when that is no larger, and on
// assets stored before there was one.
export const VARIANT_SIDE = {
  micro: 128,
  thumb: 256,
  medium: 1024,
  display: 4096,
};

export interface ImageAsset {
  // SHA-256 of the file, hex.
  id: string;
  // "animated": GIF, animated WebP or APNG. Variants hold the first frame of
  // animated images and videos.
  kind: "image" | "animated" | "video";
  // Original size after EXIF orientation, also when the stored file is a
  // scaled down one: items keep the size they would have had.
  width: number;
  height: number;
  blobs: Record<Variant, Blob>;
  // The file as added, on animated images and videos only, to play them.
  original?: Blob;
  // On animated images only; more than 1.
  frameCount?: number;
  // On videos only, in seconds.
  duration?: number;
}

// WebP quality of the file that replaces a scaled down image.
const DOWNSCALE_QUALITY = 0.9;

// The image's asset, and the file to store as its `original`: `source`, or
// with `downscale` a WebP of a still image scaled down to
// VARIANT_SIDE.display when it is larger than that and the WebP is lighter
// (docs/IN-PROGRESS.md, "Giảm kích thước ảnh khi thêm"). `blobs.display` is
// `file` itself when the file is small enough to upload as is. `id` is the
// caller's, made from `file`.
export async function createImageAsset(
  source: Blob,
  id: string,
  maxTextureSide: number,
  downscale: boolean,
): Promise<{ asset: ImageAsset; file: Blob }> {
  // Decodes the first frame of an animated image.
  const bitmap = await createImageBitmap(source, {
    imageOrientation: "from-image",
  });
  const { width, height } = bitmap;
  const displaySide = Math.min(VARIANT_SIDE.display, maxTextureSide);

  try {
    const longSide = Math.max(width, height);
    const scale = downscale && longSide > VARIANT_SIDE.display;
    const [frameCount, micro, thumb, medium, scaled] = await Promise.all([
      countFrames(source),
      resize(bitmap, VARIANT_SIDE.micro),
      resize(bitmap, VARIANT_SIDE.thumb),
      longSide > VARIANT_SIDE.medium
        ? resize(bitmap, VARIANT_SIDE.medium)
        : undefined,
      scale
        ? resize(bitmap, VARIANT_SIDE.display, DOWNSCALE_QUALITY)
        : undefined,
    ]);
    const animated = frameCount > 1;
    const file =
      scaled && !animated && scaled.size < source.size ? scaled : source;
    const fileSide =
      file === source ? Math.max(width, height) : VARIANT_SIDE.display;
    // Small enough to upload as is: skip re-encoding.
    const display =
      fileSide <= displaySide ? file : await resize(bitmap, displaySide);
    return {
      asset: {
        id,
        kind: animated ? "animated" : "image",
        width,
        height,
        blobs: { micro, thumb, medium: medium ?? display, display },
        original: animated ? source : undefined,
        frameCount: animated ? frameCount : undefined,
      },
      file,
    };
  } finally {
    bitmap.close();
  }
}

// Main thread only: decodes the first frame through a <video>. Rejects with
// "videoUnsupported" when the browser can't decode the file (codec, damaged
// file) and "noVideo" when it has no picture (audio only).
export async function createVideoAsset(
  source: Blob,
  id: string,
  maxTextureSide: number,
): Promise<ImageAsset> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const url = URL.createObjectURL(source);
  video.src = url;
  try {
    await videoEvent(video, "loadeddata");
    if (!video.videoWidth || !video.videoHeight) throw new AppError("noVideo");
    // Some recorded WebM have no length in the file: the browser says
    // Infinity until it has read to the end, which seeking past it does.
    if (video.duration === Infinity) {
      video.currentTime = Number.MAX_SAFE_INTEGER;
      await videoEvent(video, "seeked");
    }
    video.currentTime = 0;
    await videoEvent(video, "seeked");
    const bitmap = await createImageBitmap(video);
    try {
      return {
        id,
        kind: "video",
        width: bitmap.width,
        height: bitmap.height,
        blobs: await frameVariants(
          bitmap,
          Math.min(VARIANT_SIDE.display, maxTextureSide),
        ),
        original: source,
        duration: video.duration,
      };
    } finally {
      bitmap.close();
    }
  } finally {
    // Lets the browser free the decoder now rather than on garbage collection.
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

// How long a video may take to load or seek before it counts as unreadable.
const VIDEO_TIMEOUT = 10_000;

// Resolves on the video's next `type` event; rejects on an `error` event or
// when none comes within VIDEO_TIMEOUT.
function videoEvent(video: HTMLVideoElement, type: "loadeddata" | "seeked") {
  return new Promise<void>((resolve, reject) => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      reject(new AppError("videoUnsupported"));
    }, VIDEO_TIMEOUT);
    const done = (error?: AppError) => {
      clearTimeout(timer);
      controller.abort();
      if (error) reject(error);
      else resolve();
    };
    const { signal } = controller;
    video.addEventListener(type, () => done(), { signal });
    video.addEventListener(
      "error",
      () => done(new AppError("videoUnsupported", 0, { cause: video.error })),
      { signal },
    );
  });
}

// The image's frame count. 1 where the browser has no ImageDecoder or can't
// decode the type with it: the image stays still.
async function countFrames(source: Blob) {
  if (
    typeof ImageDecoder === "undefined" ||
    !(await ImageDecoder.isTypeSupported(source.type))
  ) {
    return 1;
  }
  const decoder = new ImageDecoder({
    data: source.stream(),
    type: source.type,
  });
  try {
    // Not `track.animated`: Chrome sets it on every GIF, even one frame.
    // The frame count is final once all the data is read.
    await decoder.completed;
    return decoder.tracks.selectedTrack?.frameCount ?? 1;
  } catch {
    return 1;
  } finally {
    decoder.close();
  }
}

// The variants of a frame of a video or an animated image, `display` at
// most `displaySide`. All re-encoded: the file itself isn't an image.
export async function frameVariants(
  bitmap: ImageBitmap,
  displaySide: number,
): Promise<Record<Variant, Blob>> {
  const longSide = Math.min(Math.max(bitmap.width, bitmap.height), displaySide);
  const [micro, thumb, medium, display] = await Promise.all([
    resize(bitmap, VARIANT_SIDE.micro),
    resize(bitmap, VARIANT_SIDE.thumb),
    longSide > VARIANT_SIDE.medium
      ? resize(bitmap, VARIANT_SIDE.medium)
      : undefined,
    resize(bitmap, displaySide),
  ]);
  return { micro, thumb, medium: medium ?? display, display };
}

async function resize(
  bitmap: ImageBitmap,
  longSide: number,
  quality = 0.85,
): Promise<Blob> {
  const scale = Math.min(1, longSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const resized = await createImageBitmap(bitmap, {
    resizeWidth: width,
    resizeHeight: height,
    resizeQuality: "high",
  });
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext("2d")!.drawImage(resized, 0, 0);
  resized.close();
  return canvas.convertToBlob({ type: "image/webp", quality });
}

// Small copies of an animated image's frames, `height` px tall (not taller
// than the frame), in order, as WebP. Decodes one frame at a time; stop
// iterating to close the decoder.
export async function* frameThumbs(
  source: Blob,
  frameCount: number,
  height: number,
): AsyncGenerator<Blob> {
  const decoder = new ImageDecoder({
    data: source.stream(),
    type: source.type,
  });
  try {
    for (let index = 0; index < frameCount; index++) {
      const { image } = await decoder.decode({ frameIndex: index });
      const scale = Math.min(1, height / image.displayHeight);
      const canvas = new OffscreenCanvas(
        Math.max(1, Math.round(image.displayWidth * scale)),
        Math.max(1, Math.round(image.displayHeight * scale)),
      );
      const context = canvas.getContext("2d")!;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
      yield await canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
    }
  } finally {
    decoder.close();
  }
}
