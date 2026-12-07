import { AppError } from "@/lib/error";
import { getUrlFileName } from "@/lib/url";
import { request, toastError, type RequestOptions } from "@/services/request";

// Our CORS proxy (cors-proxy/); no fallback when unset.
const PROXY_URL: string | undefined = import.meta.env.VITE_CORS_PROXY_URL;

// Larger files fail with "tooLarge", without asking; same cap as the proxy.
// Files from disk have no limit.
const MAX_FILE_BYTES = 100 * 1024 * 1024;

// Downloads a file from a user-given URL. Tries the URL directly first, and
// through the CORS proxy when the browser blocks it (docs/DONE.md, "Đưa ảnh
// vào board"). Throws an AppError like `request`. `onProgress` gets the
// downloaded fraction (0–1) as data arrives, or undefined once if the
// response has no size.
export async function getExternalFile(
  url: string,
  {
    toast: showToast = false,
    onProgress,
    ...init
  }: RequestOptions & { onProgress?: (fraction?: number) => void } = {},
) {
  let blob: Blob;
  try {
    let response: Response;
    try {
      response = await request(url, init);
    } catch (error) {
      // A CORS block looks like any other network error, so retry them all.
      if (!PROXY_URL || !(error instanceof AppError)) throw error;
      if (error.reason !== "network") throw error;
      response = await request(
        `${PROXY_URL}?url=${encodeURIComponent(url)}`,
        init,
      ).catch((error: unknown) => {
        // The proxy refuses files over its cap with 413.
        if (error instanceof AppError && error.statusCode === 413)
          throw new AppError("tooLarge", 0, { cause: error });
        throw error;
      });
    }
    blob = await readBlob(response, init.signal, onProgress);
  } catch (error) {
    if (showToast && error instanceof AppError) toastError(error);
    throw error;
  }
  return new File([blob], getUrlFileName(url), { type: blob.type });
}

// Reads the body, stopping as soon as it passes MAX_FILE_BYTES.
// Content-Length may be missing or wrong, so it also counts while reading.
async function readBlob(
  response: Response,
  signal?: AbortSignal | null,
  onProgress?: (fraction?: number) => void,
) {
  const total = Number(response.headers.get("Content-Length"));
  if (total > MAX_FILE_BYTES) throw new AppError("tooLarge");
  onProgress?.(total > 0 ? 0 : undefined);
  const type = response.headers.get("Content-Type") ?? "";
  if (!response.body) return new Blob([], { type });
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_FILE_BYTES) {
        void reader.cancel();
        throw new AppError("tooLarge");
      }
      chunks.push(value);
      // Capped: a wrong or compressed Content-Length can be passed.
      if (total > 0) onProgress?.(Math.min(received / total, 1));
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(signal?.aborted ? "aborted" : "network", 0, {
      cause: error,
    });
  }
  return new Blob(chunks, { type });
}
