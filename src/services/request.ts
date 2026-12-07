// fetch with the defaults for requests to third-party servers (user-given
// URLs, docs/DONE.md, "Đưa ảnh vào board"). Callers can override any of them
// through `init`.
import { toast } from "sonner";

import { AppError } from "@/lib/error";
import i18n from "@/lib/i18n";

const defaults: RequestInit = {
  // No cookies or auth to third-party servers (docs/PLAN.md, security).
  credentials: "omit",
  // Send only the app's origin, not the board URL. Some hosts (cdn.donmai.us)
  // refuse requests with no Referer.
  referrerPolicy: "strict-origin-when-cross-origin",
};

export type RequestOptions = RequestInit & {
  // Show a toast for the error before throwing it (not for aborts).
  toast?: boolean;
};

// Resolves only with a 2xx response; otherwise throws an AppError, with
// reason "aborted" when cancelled through `signal`.
export async function request(
  input: RequestInfo | URL,
  { toast: showToast = false, ...init }: RequestOptions = {},
) {
  try {
    // `false` is reliable; `true` may still mean no internet, which fetch
    // reports as a network error.
    if (!navigator.onLine) throw new AppError("offline");
    let response: Response;
    try {
      response = await fetch(input, { ...defaults, ...init });
    } catch (error) {
      if (init.signal?.aborted)
        throw new AppError("aborted", 0, { cause: error });
      // The network may have gone away while waiting.
      throw new AppError(navigator.onLine ? "network" : "offline", 0, {
        cause: error,
      });
    }
    if (!response.ok) throw new AppError("http", response.status);
    return response;
  } catch (error) {
    if (showToast && error instanceof AppError) toastError(error);
    throw error;
  }
}

// The user-facing message for an error.
export function errorMessage(error: AppError) {
  return i18n.t(`error.${error.reason}`, { status: error.statusCode });
}

// Shows the error's message as a toast; aborts show nothing.
export function toastError(error: AppError) {
  if (error.reason === "aborted") return;
  toast.error(errorMessage(error));
}
