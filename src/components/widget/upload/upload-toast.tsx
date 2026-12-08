import { Circle as IconCircle } from "pulsoicon-react/icons/circle";
import { CircleAlert as IconErrorCircle } from "pulsoicon-react/icons/circle-alert";
import { CircleCheck as IconCheckmarkCircle } from "pulsoicon-react/icons/circle-check";
import { LoaderCircle as IconSpinner } from "pulsoicon-react/icons/loader-circle";
import { X as IconDismiss } from "pulsoicon-react/icons/x";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/cn";
import i18n from "@/lib/i18n";

export type UploadStatus = "idle" | "processing" | "success" | "error";

export interface UploadToastProps {
  // `error` is the message shown under a failed file. `onCancel`, when set,
  // shows a button that cancels that file.
  files: {
    name: string;
    status: UploadStatus;
    error?: string;
    // 0–100 while processing; without it a file in progress shows 50%.
    progress?: number;
    onCancel?: () => void;
  }[];
  // Takes the list's full height even with few rows, so the toast keeps its
  // size as rows come and go.
  fixedHeight?: boolean;
}

// Toast body listing each file being added: status icon, name and progress.
// Decoding reports no progress midway, so a file in progress shows its
// `progress`, or a fixed 50%, until it finishes.
export function UploadToast({ files, fixedHeight }: UploadToastProps) {
  return (
    // The height cap goes on the viewport, which is what scrolls. Radix wraps
    // the content in a `display: table` div that grows to the longest name;
    // `block` keeps it at the toast width so names truncate. `-mr-3` pulls
    // the area into the toast padding and `pr-3` gives the rows their width
    // back, so the scrollbar sits in the padding instead of over the rows.
    <ScrollArea
      className={cn(
        "mt-2 -mr-3 [&>[data-slot=scroll-area-viewport]]:max-h-48 [&>[data-slot=scroll-area-viewport]>div]:block!",
        fixedHeight && "[&>[data-slot=scroll-area-viewport]]:h-48",
      )}
      // Sonner swipes the toast on pointerdown anywhere inside it; keep a
      // scrollbar drag from moving the toast too.
      onPointerDown={(e) => {
        if (
          e.target instanceof Element &&
          e.target.closest("[data-slot=scroll-area-scrollbar]")
        )
          e.stopPropagation();
      }}
    >
      <ul className="flex flex-col gap-3 pr-3">
        {files.map(({ name, status, error, progress, onCancel }, i) => {
          // Truncate the base name but keep the extension visible.
          // URLs without one ("https://a.org/b?c") have no extension.
          const [, base, ext] = /^(.+?)(\.\w+)?$/.exec(name) ?? [];
          return (
            <li key={i} className="group/row relative flex items-center gap-2">
              {status === "idle" && (
                <IconCircle animated={false} className="size-4 shrink-0" />
              )}
              {/* Clipped: the corners of the spinning box would overflow the
                list and toggle its scrollbar. */}
              {status === "processing" && (
                <span className="flex size-4 shrink-0 overflow-hidden">
                  <IconSpinner
                    animated={false}
                    className="size-4 animate-spin"
                  />
                </span>
              )}
              {status === "success" && (
                <IconCheckmarkCircle
                  animated={false}
                  className="size-4 shrink-0 text-green-500"
                />
              )}
              {status === "error" && (
                <IconErrorCircle
                  animated={false}
                  className="size-4 shrink-0 text-red-400"
                />
              )}
              {/* min-w-0 lets the name shrink, so long names truncate. */}
              <div className="min-w-0 flex-1">
                <span className="flex min-w-0" title={name}>
                  <span className="truncate">{base}</span>
                  <span className="shrink-0">{ext}</span>
                </span>
                <Progress
                  value={
                    {
                      idle: 0,
                      processing: progress ?? 50,
                      success: 100,
                      error: 100,
                    }[status]
                  }
                  className={cn(
                    "w-full shrink-0",
                    status === "success" &&
                      "[&>[data-slot=progress-indicator]]:bg-green-500",
                    status === "error" &&
                      "[&>[data-slot=progress-indicator]]:bg-red-400",
                  )}
                />
                {error && (
                  <p className="mt-1 text-[0.625rem] text-red-400">{error}</p>
                )}
              </div>
              {onCancel && (
                // Shown on row hover, and on keyboard focus so Tab can reach it.
                <div className="absolute top-0 right-0 bottom-0 bg-zinc-800 opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 focus-within:opacity-100">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-5"
                    aria-label={i18n.t("board.cancelFile")}
                    onClick={onCancel}
                  >
                    <IconDismiss animated={false} className="size-3" />
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </ScrollArea>
  );
}

// Batches with more files than this list only the files in progress and
// the failed ones, not a row per file.
const MAX_ROWS = 20;

// Opens a loading toast with one row per file and returns handles to update
// it. The rows stay in the final toast, so it shows which files failed.
// `onCancel`, when set, shows a button that cancels the whole batch.
export function showUploadToast(names: string[], onCancel?: () => void) {
  const statuses: UploadStatus[] = names.map(() => "idle");
  const errors: (string | undefined)[] = [];
  const cancels: ((() => void) | undefined)[] = [];
  const progresses: (number | undefined)[] = [];
  // Whether the cancel button was clicked.
  let cancelled = false;
  // None when no row is listed, so the toast has no empty space for them.
  // While a large batch is `loading`, its rows come and go: the list keeps
  // its full height from the start, so the toast, which grows upward, doesn't
  // move the cancel button on its title row.
  const rows = (loading: boolean) => {
    const large = names.length > MAX_ROWS;
    const files = names.flatMap((name, i) =>
      large && statuses[i] !== "processing" && statuses[i] !== "error"
        ? []
        : {
            name,
            status: statuses[i],
            // Decoding gives no reason, so a failure without one reads as
            // that.
            error:
              statuses[i] === "error"
                ? (errors[i] ?? i18n.t("board.readFailed"))
                : undefined,
            progress: progresses[i],
            onCancel: cancels[i],
          },
    );
    return files.length || (large && loading) ? (
      <UploadToast files={files} fixedHeight={large && loading} />
    ) : undefined;
  };
  // Undefined until the toast opens, on the first update.
  let id: string | number | undefined;
  const update = () => {
    const title = i18n.t("board.adding", {
      count: names.length,
      done: statuses.filter((s) => s === "success" || s === "error").length,
    });
    id = toast.loading(
      // The cancel button sits on the title's row. Not sonner's `cancel` or
      // `action`: those close the toast on click, and this one stays to show
      // what was added.
      onCancel ? (
        <div className="flex items-center justify-between gap-2">
          {title}
          <Button
            variant="ghost"
            tone="destructive"
            size="sm"
            onClick={() => {
              cancelled = true;
              onCancel();
            }}
          >
            {i18n.t("board.cancelAdding")}
          </Button>
        </div>
      ) : (
        title
      ),
      {
        id,
        description: rows(true),
        // The rows already show each file's status, so drop the toast icon.
        icon: null,
      },
    );
  };
  update();
  return {
    // `error` is the message for a failed file; see `rows`.
    setStatus(i: number, status: UploadStatus, error?: string) {
      statuses[i] = status;
      errors[i] = error;
      update();
    },
    // Sets row `i`'s bar to `value` (0–100) while it is processing; no
    // `value` goes back to 50%. Rounds to whole percents, so a stream of small
    // steps doesn't redraw the toast.
    setProgress(i: number, value?: number) {
      const rounded = value === undefined ? undefined : Math.round(value);
      if (rounded === progresses[i]) return;
      progresses[i] = rounded;
      update();
    },
    // Shows a cancel button on row `i` that calls `cancel`; no `cancel`
    // removes it.
    setCancel(i: number, cancel?: () => void) {
      cancels[i] = cancel;
      update();
    },
    // Swaps the loading title for a summary of how many files were added.
    // Always a success toast: the rows already show which files failed.
    // Files the batch stopped before (cancelled, storage full) read as not
    // added, not as failed.
    finish(added: number) {
      const total = names.length;
      const failed = statuses.filter((s) => s === "error").length;
      // Files the batch never finished: cancelled ones show as failed, with
      // that as the reason; after a stop for another reason (storage full),
      // as not started.
      for (const [i, status] of statuses.entries()) {
        if (status !== "processing" && status !== "idle") continue;
        if (cancelled) {
          statuses[i] = "error";
          errors[i] = i18n.t("error.aborted");
        } else statuses[i] = "idle";
      }
      const title =
        added === total
          ? i18n.t("board.added", { count: added })
          : added + failed === total
            ? i18n.t("board.addedWithFailed", { count: added, failed })
            : i18n.t("board.addedPartly", { count: total, added });
      toast.success(title, {
        id,
        description: rows(false),
        icon: null,
        // Lets a drag on the title reach the toast, so it swipes to close.
        // Not selectable either: sonner ignores the swipe while text is
        // selected.
        classNames: { title: "pointer-events-none select-none" },
      });
    },
    dismiss() {
      toast.dismiss(id);
    },
  };
}
