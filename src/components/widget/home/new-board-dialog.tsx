import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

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
import { BOARD_NAME_MAX, DEFAULT_BOARD_NAME } from "@/storage/board-doc";
import { createBoard } from "@/storage/boards";

export interface NewBoardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Asks for a name and whether to scale down images added to the board, then
// creates the board and stays on the home page, where it shows in the list.
// An empty name gives the default one.
export function NewBoardDialog({ open, onOpenChange }: NewBoardDialogProps) {
  const { t } = useTranslation();
  const id = useId();
  const [name, setName] = useState("");
  const [downscale, setDownscale] = useState(false);

  // The next open starts from an empty field, with the option off.
  const setOpen = (next: boolean) => {
    onOpenChange(next);
    if (next) return;
    setName("");
    setDownscale(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent aria-describedby={undefined}>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void createBoard(name.trim() || DEFAULT_BOARD_NAME, downscale);
            setOpen(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("home.newBoardTitle")}</DialogTitle>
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
              placeholder={DEFAULT_BOARD_NAME}
              maxLength={BOARD_NAME_MAX}
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
            />
          </div>
          {/* The label holds the checkbox, so the whole row toggles it. */}
          <label className="flex cursor-default items-start gap-2">
            <Checkbox
              className="mt-0.5"
              checked={downscale}
              aria-describedby={`${id}-downscale`}
              onChange={(e) => setDownscale(e.currentTarget.checked)}
            />
            <span className="grid gap-1">
              <span className="text-[0.8125rem]">
                {t("home.downscaleImages")}
              </span>
              <span id={`${id}-downscale`} className="text-xs text-zinc-400">
                {t("home.downscaleImagesDescription")}
              </span>
            </span>
          </label>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" size="lg">
                {t("home.cancel")}
              </Button>
            </DialogClose>
            <Button type="submit" size="lg">
              {t("home.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
