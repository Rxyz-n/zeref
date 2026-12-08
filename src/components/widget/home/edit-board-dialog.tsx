import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Checkbox } from "@/components/form/checkbox";
import { Input } from "@/components/form/input";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/overlay/dialog";
import { Button } from "@/components/ui/button";
import { BOARD_NAME_MAX } from "@/storage/board-doc";
import { editBoard, loadDownscaleImages } from "@/storage/boards";
import type { BoardMeta } from "@/storage/db";

export interface EditBoardDialogProps {
  board: BoardMeta;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Renames the board and turns scaling down added images on or off. An empty
// name keeps the current one. Saving with nothing changed only closes, so a
// tab that has the board open keeps it.
export function EditBoardDialog({
  board,
  open,
  onOpenChange,
}: EditBoardDialogProps) {
  const { t } = useTranslation();
  const id = useId();
  // What the user typed or picked; null while untouched, so the board's
  // current values show.
  const [name, setName] = useState<string | null>(null);
  const [downscale, setDownscale] = useState<boolean | null>(null);
  // The board's current option; undefined until read.
  const [savedDownscale, setSavedDownscale] = useState<boolean>();

  // Reads the option each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void loadDownscaleImages(board.id).then((value) => {
      if (!cancelled) setSavedDownscale(value);
    });
    return () => {
      cancelled = true;
    };
  }, [open, board.id]);

  // The next open starts from the board's values.
  const setOpen = (next: boolean) => {
    onOpenChange(next);
    if (next) return;
    setName(null);
    setDownscale(null);
    setSavedDownscale(undefined);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent aria-describedby={undefined}>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            // Not read yet: nothing to save.
            if (savedDownscale === undefined) return;
            const nextName = name?.trim() || board.name;
            const nextDownscale = downscale ?? savedDownscale;
            if (nextName !== board.name || nextDownscale !== savedDownscale) {
              editBoard(board.id, nextName, nextDownscale).catch(
                (error: unknown) => {
                  console.error(error);
                  toast.error(t("board.saveFailed"));
                },
              );
            }
            setOpen(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("home.editBoardTitle")}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-2">
            <label htmlFor={id} className="text-[0.8125rem]">
              {t("home.boardName")}
            </label>
            <Input
              id={id}
              size="lg"
              autoComplete="off"
              spellCheck={false}
              maxLength={BOARD_NAME_MAX}
              value={name ?? board.name}
              onChange={(e) => setName(e.currentTarget.value)}
            />
          </div>
          {/* The label holds the checkbox, so the whole row toggles it. */}
          <label className="flex cursor-default items-start gap-2">
            <Checkbox
              className="mt-0.5"
              disabled={savedDownscale === undefined}
              checked={downscale ?? savedDownscale ?? false}
              aria-describedby={`${id}-downscale`}
              onChange={(e) => setDownscale(e.currentTarget.checked)}
            />
            <span className="grid gap-1">
              <span className="text-[0.8125rem]">
                {t("home.downscaleImages")}
              </span>
              <span id={`${id}-downscale`} className="text-xs text-zinc-400">
                {t("home.downscaleImagesEditDescription")}
              </span>
            </span>
          </label>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" size="lg">
                {t("home.cancel")}
              </Button>
            </DialogClose>
            <Button
              type="submit"
              size="lg"
              disabled={savedDownscale === undefined}
            >
              {t("home.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
