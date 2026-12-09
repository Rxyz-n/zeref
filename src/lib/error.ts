// The one error shape used across the app. Throw an AppError; turn anything
// caught (including errors from libraries) into one with toErrorResponse.

export type ErrorReason =
  // No network.
  | "offline"
  // A request failed before any response: CORS, bad host, server down. The
  // browser reports all of these the same way, so they can't be told apart.
  | "network"
  // The server answered with a non-2xx status.
  | "http"
  // The response is larger than we accept.
  | "tooLarge"
  // Cancelled on purpose; callers usually ignore it.
  | "aborted"
  // The browser can't decode the video: unsupported codec or damaged file.
  | "videoUnsupported"
  // The video file has no picture, only sound.
  | "noVideo"
  // The browser's storage for the site is full.
  | "quotaExceeded"
  // The file isn't a board file (.zeref), or is damaged.
  | "invalidBoardFile"
  // The board file was made by a newer version of the app.
  | "newerBoardFile"
  | "unknown";

export interface ErrorResponse {
  // HTTP status, or 0 when there was no response.
  statusCode: number;
  reason: ErrorReason;
  // Technical detail for logs. User-facing text comes from `error.<reason>`
  // in the locales.
  message: string;
}

export class AppError extends Error implements ErrorResponse {
  readonly statusCode: number;
  readonly reason: ErrorReason;

  constructor(reason: ErrorReason, statusCode = 0, options?: ErrorOptions) {
    super(statusCode ? `${reason} (HTTP ${statusCode})` : reason, options);
    this.name = "AppError";
    this.reason = reason;
    this.statusCode = statusCode;
  }
}

// Whether `error` is a full storage. Dexie may wrap it as `inner`.
export function isQuotaError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "QuotaExceededError" ||
    isQuotaError((error as { inner?: unknown }).inner)
  );
}

export function toErrorResponse(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof DOMException && error.name === "AbortError")
    return new AppError("aborted", 0, { cause: error });
  return new AppError("unknown", 0, { cause: error });
}
