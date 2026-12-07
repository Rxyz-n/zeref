import IconAdd from "~icons/fluent/add-16-regular";
import IconGrayscaleFilled from "~icons/fluent/circle-half-fill-16-filled";
import IconGrayscale from "~icons/fluent/circle-half-fill-16-regular";
import IconFlipFilled from "~icons/fluent/flip-horizontal-16-filled";
import IconFlip from "~icons/fluent/flip-horizontal-16-regular";
import IconSubtract from "~icons/fluent/subtract-16-regular";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Separator } from "@/components/ui/separator";
import { isTextField } from "@/lib/dom";
import { formatShortcut, matchesShortcut, SHORTCUTS } from "@/lib/shortcuts";
import { useBoardStore } from "@/stores/board";

import { BoardMenu } from "../../components/widget/toolbar/board-menu";
import { BoardNameInput } from "../../components/widget/toolbar/board-name-input";
import { GridPopover } from "../../components/widget/toolbar/grid-popover";
import { ToolbarButton } from "../../components/widget/toolbar/toolbar-button";
import { ZoomInput } from "../../components/widget/toolbar/zoom-input";

export interface ToolbarProps {
  // Called with the image files picked from the menu.
  onUploadFiles: (files: File[]) => void;
}

// Floating toolbar, fixed at the top-center of the viewport.
export function Toolbar({ onUploadFiles }: ToolbarProps) {
  const { t } = useTranslation();
  const canvas = useBoardStore((s) => s.canvas);
  const flipped = useBoardStore((s) => s.flipped);
  const toggleFlip = useBoardStore((s) => s.toggleFlip);
  const grayscale = useBoardStore((s) => s.grayscale);

  // Flips the canvas or toggles black and white.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const flip = matchesShortcut(e, SHORTCUTS.flipCanvas);
      if (!flip && !matchesShortcut(e, SHORTCUTS.grayscale)) return;
      if (isTextField(e.target)) return;
      e.preventDefault();
      if (e.repeat) return;
      if (flip) toggleFlip();
      else canvas?.toggleGrayscale();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleFlip, canvas]);

  return (
    <div
      role="toolbar"
      data-slot="toolbar"
      className="fixed top-3 left-1/2 z-40 flex -translate-x-1/2 cursor-default items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 p-1 text-zinc-100 shadow-lg select-none"
    >
      <BoardMenu onUploadFiles={onUploadFiles} />
      <Separator orientation="vertical" className="mx-1 h-4 self-center" />
      <BoardNameInput />
      <Separator orientation="vertical" className="mx-1 h-4 self-center" />
      <ToolbarButton
        tooltip={t("toolbar.zoomOut")}
        shortcut={formatShortcut(SHORTCUTS.zoomOut)}
        onClick={() => canvas?.zoomOut()}
      >
        <IconSubtract />
      </ToolbarButton>
      <ZoomInput />
      <ToolbarButton
        tooltip={t("toolbar.zoomIn")}
        shortcut={formatShortcut(SHORTCUTS.zoomIn)}
        onClick={() => canvas?.zoomIn()}
      >
        <IconAdd />
      </ToolbarButton>
      <Separator orientation="vertical" className="mx-1 h-4 self-center" />
      <ToolbarButton
        tooltip={t("toolbar.flipCanvas")}
        shortcut={formatShortcut(SHORTCUTS.flipCanvas)}
        active={flipped}
        aria-pressed={flipped}
        onClick={toggleFlip}
      >
        {flipped ? <IconFlipFilled /> : <IconFlip />}
      </ToolbarButton>
      <ToolbarButton
        tooltip={t("toolbar.grayscale")}
        shortcut={formatShortcut(SHORTCUTS.grayscale)}
        active={grayscale}
        aria-pressed={grayscale}
        onClick={() => canvas?.toggleGrayscale()}
      >
        {grayscale ? <IconGrayscaleFilled /> : <IconGrayscale />}
      </ToolbarButton>
      <GridPopover />
    </div>
  );
}
