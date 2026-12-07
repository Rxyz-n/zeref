import IconGridFilled from "~icons/fluent/border-all-16-filled";
import IconGrid from "~icons/fluent/border-all-16-regular";
import IconChevronDown from "~icons/fluent/chevron-down-16-regular";
import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Checkbox } from "@/components/form/checkbox";
import { InputGroupButton } from "@/components/form/input-group";
import { NumberField } from "@/components/form/number-field";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/overlay/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/overlay/popover";
import { Separator } from "@/components/ui/separator";
import {
  GRID_MAJOR_EVERY_MAX,
  GRID_SIZE_MAX,
  GRID_SIZE_MIN,
  GRID_SIZE_PRESETS,
} from "@/lib/grid";
import { formatShortcut, matchesShortcut, SHORTCUTS } from "@/lib/shortcuts";
import { useBoardStore } from "@/stores/board";

import { ToolbarButton } from "./toolbar-button";

// Toolbar button that opens the grid settings. The icon fills while the grid
// is shown.
export function GridPopover() {
  const { t } = useTranslation();
  const id = useId();
  const grid = useBoardStore((s) => s.grid);
  const update = useBoardStore((s) => s.updateGrid);
  // Pending color update; see the color input below.
  const colorFrame = useRef(0);

  // Shows/hides the grid or toggles snapping.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const toggleGrid = matchesShortcut(e, SHORTCUTS.toggleGrid);
      const toggleSnap = matchesShortcut(e, SHORTCUTS.toggleSnap);
      if (!toggleGrid && !toggleSnap) return;
      e.preventDefault();
      if (e.repeat) return;
      if (toggleSnap) update({ snap: !grid.snap });
      else update({ visible: !grid.visible });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [grid, update]);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <ToolbarButton
          tooltip={t("grid.title")}
          shortcut={formatShortcut(SHORTCUTS.toggleGrid)}
          active={grid.visible}
        >
          {grid.visible ? <IconGridFilled /> : <IconGrid />}
        </ToolbarButton>
      </PopoverTrigger>
      <PopoverContent aria-label={t("grid.title")} className="w-72">
        <div className="flex flex-col">
          {/* Each row is a label, so the whole row toggles its checkbox. */}
          <label className="flex h-7 cursor-default items-center gap-2">
            <Checkbox
              checked={grid.visible}
              onChange={(e) => update({ visible: e.currentTarget.checked })}
            />
            {t("grid.show")}
            <span className="ml-auto text-[0.6875rem] text-zinc-400">
              {formatShortcut(SHORTCUTS.toggleGrid)}
            </span>
          </label>
          <label className="flex h-7 cursor-default items-center gap-2">
            <Checkbox
              checked={grid.snap}
              onChange={(e) => update({ snap: e.currentTarget.checked })}
            />
            {t("grid.snap")}
            <span className="ml-auto text-[0.6875rem] text-zinc-400">
              {formatShortcut(SHORTCUTS.toggleSnap)}
            </span>
          </label>
        </div>
        <Separator className="-mx-3 my-3 w-auto" />
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 whitespace-nowrap *:even:justify-self-end">
          <label htmlFor={`${id}-size`}>{t("grid.size")}</label>
          <NumberField
            className="w-28"
            id={`${id}-size`}
            value={grid.size}
            min={GRID_SIZE_MIN}
            max={GRID_SIZE_MAX}
            onValueChange={(size) => update({ size })}
            addon={
              <>
                px
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <InputGroupButton aria-label={t("grid.sizePresets")}>
                      <IconChevronDown />
                    </InputGroupButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-0">
                    <DropdownMenuRadioGroup
                      value={String(grid.size)}
                      onValueChange={(size) => update({ size: Number(size) })}
                    >
                      {GRID_SIZE_PRESETS.map((size) => (
                        <DropdownMenuRadioItem
                          key={size}
                          value={String(size)}
                          className="font-mono tabular-nums"
                        >
                          {size}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            }
          />
          <label htmlFor={`${id}-major`}>{t("grid.majorEvery")}</label>
          <NumberField
            className="w-28"
            id={`${id}-major`}
            value={grid.majorEvery}
            min={0}
            max={GRID_MAJOR_EVERY_MAX}
            onValueChange={(majorEvery) => update({ majorEvery })}
            addon={t("grid.cells")}
          />
          <label htmlFor={`${id}-color`}>{t("grid.color")}</label>
          <div className="flex items-center gap-2">
            {/* Native picker; the swatch shows the picked color. Dragging in
                the picker fires input on every pointer move, and the picker
                is drawn on this page's main thread, so apply at most one
                update per frame. Uncontrolled, or React would write the
                older state back into the input after each event. */}
            <input
              id={`${id}-color`}
              type="color"
              defaultValue={grid.color}
              onChange={(e) => {
                const color = e.currentTarget.value;
                cancelAnimationFrame(colorFrame.current);
                colorFrame.current = requestAnimationFrame(() =>
                  update({ color }),
                );
              }}
              className="h-7 w-28 shrink-0 cursor-default rounded-md border border-zinc-700 bg-zinc-900 p-1 outline-none focus-visible:ring-3 focus-visible:ring-iris-400 [&::-moz-color-swatch]:rounded-sm [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0"
            />
          </div>
          <label htmlFor={`${id}-opacity`}>{t("grid.opacity")}</label>
          <NumberField
            className="w-28"
            id={`${id}-opacity`}
            value={Math.round(grid.opacity * 100)}
            min={0}
            max={100}
            onValueChange={(percent) => update({ opacity: percent / 100 })}
            addon="%"
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
