import { useTranslation } from "react-i18next";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/overlay/popover";
import { Button } from "@/components/ui/button";
import { ToolbarButton } from "@/components/widget/toolbar/toolbar-button";
import { cn } from "@/lib/cn";
import { useBoardStore } from "@/stores/board";

// Speeds offered, 0.25× to 2× as in docs/DONE.md.
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

// Playback bar button showing the speed, opening a row of speeds to pick
// one for the selected GIFs or videos. `anchor` is the bar's element: the
// popover renders into it to scale with the bar.
export function SpeedPopover({
  speed,
  anchor,
  open,
  onOpenChange,
}: {
  speed: number;
  anchor: HTMLElement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const canvas = useBoardStore((s) => s.canvas);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <ToolbarButton
          tooltip={t("board.playback.speed")}
          className="h-8 w-auto min-w-8 px-1.5 font-mono text-[0.8125rem] font-semibold tabular-nums"
        >
          {t("board.playback.speedValue", { value: speed })}
        </ToolbarButton>
      </PopoverTrigger>
      <PopoverContent
        aria-label={t("board.playback.speed")}
        side="top"
        // The bar's element passes pointer events through, so the popover
        // takes them back.
        container={anchor}
        className="pointer-events-auto flex w-auto gap-0.5 p-1"
      >
        {SPEEDS.map((value) => {
          const selected = value === speed;
          return (
            <Button
              key={value}
              variant="ghost"
              tone={selected ? "primary" : "secondary"}
              aria-pressed={selected}
              onClick={() => {
                canvas?.setSpeed(value);
                onOpenChange(false);
              }}
              className={cn(
                "rounded-sm px-2 font-mono text-[0.8125rem] tabular-nums",
                selected &&
                  "bg-iris-500/15 hover:bg-iris-500/25 active:bg-iris-500/35",
              )}
            >
              {t("board.playback.speedValue", { value })}
            </Button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
