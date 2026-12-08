import { Plus as IconAdd } from "pulsoicon-react/icons/plus";
import { X as IconDismiss } from "pulsoicon-react/icons/x";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Input } from "@/components/form/input";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/overlay/dialog";
import { Button } from "@/components/ui/button";
import { toErrorResponse } from "@/lib/error";
import { getUrlFileName, parseHttpUrl } from "@/lib/url";
import { getExternalFile } from "@/services/get-external-file";
import { errorMessage } from "@/services/request";
import { useBoardStore } from "@/stores/board";

import { showUploadToast } from "./upload-toast";

export interface UploadUrlDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Dialog that downloads files from URLs and adds them to the board.
export function UploadUrlDialog({ open, onOpenChange }: UploadUrlDialogProps) {
  const { t } = useTranslation();
  // One field per URL; the + button adds another. Empty fields are skipped,
  // and Upload is allowed only when every filled field is a valid URL.
  const [values, setValues] = useState([""]);
  const filled = values.filter((value) => value.trim());
  const urls = filled.flatMap((value) => parseHttpUrl(value) ?? []);
  const valid = urls.length > 0 && urls.length === filled.length;

  // Downloads each URL directly, or through the CORS proxy when the site
  // blocks it (see docs/DONE.md, "Đưa ảnh vào board").
  const upload = async (urls: string[]) => {
    const { canvas } = useBoardStore.getState();
    if (!canvas) return;
    const progress = showUploadToast(urls.map(getUrlFileName));
    // Downloads run in parallel; a row turns red as soon as its download
    // fails, the rest stay in progress until decoded.
    const results = await Promise.allSettled(
      urls.map(async (url, i) => {
        progress.setStatus(i, "processing");
        progress.setProgress(i, 0);
        // Cancellable only while downloading; decoding can't be stopped.
        const controller = new AbortController();
        progress.setCancel(i, () => controller.abort());
        try {
          const file = await getExternalFile(url, {
            signal: controller.signal,
            // Downloading fills the bar to 90%; decoding gets the rest. An
            // unknown size falls back to the toast's fixed 50%.
            onProgress: (fraction) =>
              progress.setProgress(
                i,
                fraction === undefined ? undefined : fraction * 90,
              ),
          });
          progress.setProgress(i, 90);
          return file;
        } catch (error) {
          progress.setStatus(i, "error", errorMessage(toErrorResponse(error)));
          throw error;
        } finally {
          progress.setCancel(i);
        }
      }),
    );
    // Row index of each downloaded file, since addImages only gets those.
    const rows = results.flatMap((r, i) =>
      r.status === "fulfilled" ? [i] : [],
    );
    const files = results.flatMap((r) =>
      r.status === "fulfilled" ? [r.value] : [],
    );
    // Unmounted while downloading.
    if (useBoardStore.getState().canvas !== canvas) {
      progress.dismiss();
      return;
    }
    const added = files.length
      ? await canvas.addImages(files, undefined, undefined, (i, ok, error) =>
          progress.setStatus(
            rows[i],
            ok ? "success" : "error",
            error && errorMessage(error),
          ),
        )
      : 0;
    if (useBoardStore.getState().canvas !== canvas) {
      progress.dismiss();
      return;
    }
    progress.finish(added);
  };

  // The next open starts from a single empty field.
  const setOpen = (next: boolean) => {
    onOpenChange(next);
    if (!next) setValues([""]);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            void upload(urls);
            setOpen(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("uploadUrl.title")}</DialogTitle>
            <DialogDescription className="whitespace-pre-line">
              {t("uploadUrl.description")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            {values.map((value, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  type="url"
                  size="lg"
                  autoComplete="off"
                  spellCheck={false}
                  // Fields added with the + button take focus.
                  autoFocus={i > 0}
                  placeholder="https://example.com/image.jpg"
                  aria-invalid={!!value.trim() && !parseHttpUrl(value)}
                  value={value}
                  onChange={(e) => {
                    const next = e.currentTarget.value;
                    setValues((values) =>
                      values.map((v, j) => (j === i ? next : v)),
                    );
                  }}
                />
                {/* The last field stays, so there is always one to type in. */}
                {values.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="hover:bg-red-500/15 hover:text-red-400 active:bg-red-500/25"
                    size="icon"
                    aria-label={t("uploadUrl.removeUrl")}
                    onClick={() =>
                      setValues((values) => values.filter((_, j) => j !== i))
                    }
                  >
                    <IconDismiss animated={false} />
                  </Button>
                )}
              </div>
            ))}
            <Button
              type="button"
              tone="secondary"
              size="icon"
              className="justify-self-center"
              aria-label={t("uploadUrl.addUrl")}
              onClick={() => setValues((values) => [...values, ""])}
            >
              <IconAdd animated={false} />
            </Button>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" size="lg">
                {t("uploadUrl.cancel")}
              </Button>
            </DialogClose>
            <Button type="submit" size="lg" disabled={!valid}>
              {t("uploadUrl.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
