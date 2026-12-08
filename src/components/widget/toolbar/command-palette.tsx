import type { ParseKeys } from "i18next";
import { Search as IconSearch } from "pulsoicon-react/icons/search";
import { Terminal as IconTerminal } from "pulsoicon-react/icons/terminal";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/form/input-group";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/overlay/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/cn";
import { isTextField } from "@/lib/dom";
import { isMiniSupported } from "@/lib/mini-window";
import {
  formatShortcut,
  matchesShortcut,
  SHORTCUTS,
  type Shortcut,
} from "@/lib/shortcuts";
import {
  selectCanArrange,
  selectCanLayout,
  selectHasSelectedGroup,
  useBoardStore,
} from "@/stores/board";

import { ToolbarButton } from "./toolbar-button";

interface Command {
  // Translation key of the label; also the command's id.
  label: ParseKeys;
  shortcut?: Shortcut | Shortcut[];
  // Listed, dimmed, but can't be picked.
  disabled?: boolean;
  run: () => void;
}

// Lowercase words without diacritics, so "xep gon" finds "Xếp gọn".
const words = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

// Japanese runs words together without spaces.
const JAPANESE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u;

export interface CommandPaletteProps {
  // Called with the image files picked by Upload File.
  onUploadFiles: (files: File[]) => void;
  onShowShortcuts: () => void;
}

// Toolbar button that opens a searchable list of the board's commands, also
// opened with Ctrl/⌘ K. Commands that can't run now are listed, dimmed.
export function CommandPalette({
  onUploadFiles,
  onShowShortcuts,
}: CommandPaletteProps) {
  const { t, i18n } = useTranslation();
  const tEn = i18n.getFixedT("en");
  const canvas = useBoardStore((s) => s.canvas);
  const canArrange = useBoardStore(selectCanArrange);
  const canLayout = useBoardStore(selectCanLayout);
  const hasSelectedGroup = useBoardStore(selectHasSelectedGroup);
  const canUndo = useBoardStore((s) => s.canUndo);
  const canRedo = useBoardStore((s) => s.canRedo);
  const selectedCount = useBoardStore((s) => s.selectedCount);
  const hasSelection = selectedCount > 0;
  const selectedText = useBoardStore((s) => s.selectedText);
  const textTool = useBoardStore((s) => s.textTool);
  const grid = useBoardStore((s) => s.grid);
  const updateGrid = useBoardStore((s) => s.updateGrid);
  const toggleFlip = useBoardStore((s) => s.toggleFlip);
  const toggleHierarchy = useBoardStore((s) => s.toggleHierarchy);
  const toggleMini = useBoardStore((s) => s.toggleMini);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // Label of the highlighted command; the first one that can run when null
  // or filtered out.
  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const listId = useId();
  const fileInputId = useId();
  // The picked command, run once the palette has closed and let go of
  // focus: Edit Text focuses the text's field, which the open palette would
  // trap. The palette then closes without its exit animation, so the
  // command runs at once.
  const [picked, setPicked] = useState<(() => void) | null>(null);

  // By id, not a ref: the command list is built during render, and a ref
  // in it reads as a ref accessed during render.
  const openFilePicker = () => document.getElementById(fileInputId)?.click();

  const show = (next: boolean) => {
    if (next) {
      setQuery("");
      setActiveLabel(null);
      setPicked(null);
    }
    setOpen(next);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!matchesShortcut(e, SHORTCUTS.commandPalette)) return;
      if (isTextField(e.target)) return;
      e.preventDefault();
      setQuery("");
      setActiveLabel(null);
      setPicked(null);
      setOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // In the order of the shortcuts list. Commands held down or repeated (nudge,
  // opacity, frame steps) stay on their keys.
  const commands: Command[] = [
    {
      label: "toolbar.uploadFile",
      shortcut: SHORTCUTS.uploadFile,
      run: openFilePicker,
    },
    {
      label: "toolbar.undo",
      shortcut: SHORTCUTS.undo,
      disabled: !canUndo,
      run: () => canvas?.undo(),
    },
    {
      label: "toolbar.redo",
      shortcut: SHORTCUTS.redo,
      disabled: !canRedo,
      run: () => canvas?.redo(),
    },
    {
      label: "shortcuts.title",
      shortcut: SHORTCUTS.shortcutsPanel,
      run: onShowShortcuts,
    },
    {
      label: "toolbar.copy",
      shortcut: SHORTCUTS.copy,
      disabled: !hasSelection,
      run: () => canvas?.copy(),
    },
    {
      label: "shortcuts.cut",
      shortcut: SHORTCUTS.cut,
      disabled: !hasSelection,
      run: () => {
        canvas?.copy();
        canvas?.deleteSelected();
      },
    },
    {
      label: "toolbar.paste",
      shortcut: SHORTCUTS.paste,
      run: () => canvas?.paste(),
    },
    {
      label: "toolbar.duplicate",
      shortcut: SHORTCUTS.duplicate,
      disabled: !hasSelection,
      run: () => canvas?.duplicate(),
    },
    {
      label: "toolbar.delete",
      shortcut: SHORTCUTS.delete,
      disabled: !hasSelection,
      run: () => canvas?.deleteSelected(),
    },
    {
      label: "toolbar.group",
      shortcut: SHORTCUTS.group,
      disabled: !hasSelection,
      run: () => canvas?.groupSelection(),
    },
    {
      label: "toolbar.ungroup",
      shortcut: SHORTCUTS.ungroup,
      disabled: !hasSelectedGroup,
      run: () => canvas?.ungroupSelection(),
    },
    {
      label: "toolbar.layoutGroup",
      shortcut: SHORTCUTS.layoutGroup,
      disabled: !canLayout,
      run: () => canvas?.layoutSelection(),
    },
    {
      label: "toolbar.editText",
      shortcut: SHORTCUTS.editText,
      disabled: !selectedText,
      run: () => canvas?.editText(),
    },
    {
      label: "toolbar.textTool",
      shortcut: SHORTCUTS.textTool,
      run: () => canvas?.setTextTool(!textTool),
    },
    {
      label: "toolbar.selectAll",
      shortcut: SHORTCUTS.selectAll,
      run: () => canvas?.selectAll(),
    },
    {
      label: "toolbar.selectAllImages",
      run: () => canvas?.selectAll("image"),
    },
    {
      label: "toolbar.selectAllVideos",
      run: () => canvas?.selectAll("video"),
    },
    { label: "toolbar.selectAllGifs", run: () => canvas?.selectAll("gif") },
    {
      label: "toolbar.selectAllTexts",
      run: () => canvas?.selectAll("text"),
    },
    {
      label: "toolbar.flipHorizontal",
      shortcut: SHORTCUTS.flipSelection,
      disabled: !hasSelection,
      run: () => canvas?.flipSelection(),
    },
    {
      label: "toolbar.flipVertical",
      shortcut: SHORTCUTS.flipSelectionVertical,
      disabled: !hasSelection,
      run: () => canvas?.flipSelection(true),
    },
    {
      label: "toolbar.resetToDefault",
      disabled: !hasSelection,
      run: () => canvas?.resetSelected(),
    },
    {
      label: "toolbar.bringToFront",
      shortcut: SHORTCUTS.bringToFront,
      disabled: !hasSelection,
      run: () => canvas?.bringToFront(),
    },
    {
      label: "toolbar.sendToBack",
      shortcut: SHORTCUTS.sendToBack,
      disabled: !hasSelection,
      run: () => canvas?.sendToBack(),
    },
    {
      label: "toolbar.arrange",
      shortcut: SHORTCUTS.arrange,
      disabled: !canArrange,
      run: () => canvas?.arrange(),
    },
    {
      label: "toolbar.arrangeTight",
      shortcut: SHORTCUTS.arrangeTight,
      disabled: !canArrange,
      run: () => canvas?.arrange(true),
    },
    {
      label: "toolbar.matchHeight",
      shortcut: SHORTCUTS.matchHeight,
      disabled: selectedCount < 2,
      run: () => canvas?.matchHeight(),
    },
    {
      label: "toolbar.zoomIn",
      shortcut: SHORTCUTS.zoomIn,
      run: () => canvas?.zoomIn(),
    },
    {
      label: "toolbar.zoomOut",
      shortcut: SHORTCUTS.zoomOut,
      run: () => canvas?.zoomOut(),
    },
    {
      label: "toolbar.zoomTo100",
      shortcut: SHORTCUTS.zoomTo100,
      run: () => canvas?.zoomTo100(),
    },
    {
      label: "toolbar.zoomToFit",
      shortcut: SHORTCUTS.zoomToFit,
      run: () => canvas?.fitToScreen(),
    },
    {
      label: "toolbar.zoomToSelection",
      shortcut: SHORTCUTS.zoomToSelection,
      disabled: !hasSelection,
      run: () => canvas?.fitSelection(),
    },
    {
      label: "toolbar.flipCanvas",
      shortcut: SHORTCUTS.flipCanvas,
      run: toggleFlip,
    },
    {
      label: "toolbar.grayscale",
      shortcut: SHORTCUTS.grayscale,
      run: () => canvas?.toggleGrayscale(),
    },
    {
      label: "grid.show",
      shortcut: SHORTCUTS.toggleGrid,
      run: () => updateGrid({ visible: !grid.visible }),
    },
    {
      label: "grid.snap",
      shortcut: SHORTCUTS.toggleSnap,
      run: () => updateGrid({ snap: !grid.snap }),
    },
    {
      label: "board.hierarchy",
      shortcut: SHORTCUTS.toggleHierarchy,
      run: toggleHierarchy,
    },
    ...(isMiniSupported
      ? [
          {
            label: "toolbar.miniMode",
            shortcut: SHORTCUTS.miniMode,
            run: toggleMini,
          } satisfies Command,
        ]
      : []),
  ];

  // Every typed word must start a word of the label in the app's language,
  // or every one of the English label, so "cut" finds Cut but not Keyboard
  // Shortcuts. Japanese words match anywhere.
  const typed = words(query);
  const shown = commands.filter((command) =>
    [t(command.label), tEn(command.label)].some((label) => {
      const labelWords = words(label);
      return typed.every((word) =>
        labelWords.some((w) =>
          JAPANESE.test(word) ? w.includes(word) : w.startsWith(word),
        ),
      );
    }),
  );
  const enabled = shown.filter((command) => !command.disabled);
  const active =
    enabled.find((command) => command.label === activeLabel) ?? enabled[0];
  const optionId = (command: Command) => `${listId}-${command.label}`;

  // Keeps the highlighted command in view while moving with the arrows.
  useEffect(() => {
    if (!active) return;
    document
      .getElementById(`${listId}-${active.label}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  const pick = (command: Command) => {
    // A function given to a state setter is called as an updater.
    setPicked(() => command.run);
    setOpen(false);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={show}>
        <DialogTrigger asChild>
          <ToolbarButton
            tooltip={t("commandPalette.title")}
            shortcut={formatShortcut(SHORTCUTS.commandPalette)}
          >
            <IconTerminal animated={false} />
          </ToolbarButton>
        </DialogTrigger>
        <DialogContent
          aria-describedby={undefined}
          // Near the top, so the field stays put as the list gets shorter.
          className={cn(
            "mt-[12dvh] gap-0 overflow-hidden p-0 sm:max-w-lg",
            picked && "animate-none!",
          )}
          overlayClassName={cn(picked && "animate-none!")}
          onCloseAutoFocus={(e) => {
            if (!picked) return;
            // The board takes no focus to return to, and the trigger would
            // take Enter as a click.
            e.preventDefault();
            picked();
          }}
        >
          <DialogTitle className="sr-only">
            {t("commandPalette.title")}
          </DialogTitle>
          <div className="border-b border-zinc-700 p-2">
            <InputGroup size="lg">
              <InputGroupAddon>
                <IconSearch animated={false} />
              </InputGroupAddon>
              <InputGroupInput
                role="combobox"
                aria-label={t("commandPalette.title")}
                aria-expanded
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={active ? optionId(active) : undefined}
                placeholder={t("commandPalette.placeholder")}
                value={query}
                onChange={(e) => {
                  setQuery(e.currentTarget.value);
                  setActiveLabel(null);
                }}
                onKeyDown={(e) => {
                  // Enter also confirms a Japanese IME composition.
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (active) pick(active);
                    return;
                  }
                  const step =
                    e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
                  if (!step || !active) return;
                  e.preventDefault();
                  const index = enabled.indexOf(active) + step;
                  setActiveLabel(
                    enabled[(index + enabled.length) % enabled.length].label,
                  );
                }}
              />
            </InputGroup>
          </div>
          {/* Radix wraps the content in a `display: table` div that grows
              to the longest row; `block` keeps it at the palette's width. */}
          <ScrollArea className="[&>[data-slot=scroll-area-viewport]]:max-h-[min(20rem,60dvh)] [&>[data-slot=scroll-area-viewport]>div]:block!">
            <div
              id={listId}
              role="listbox"
              aria-label={t("commandPalette.title")}
              className="p-1"
            >
              {shown.map((command) => (
                <div
                  key={command.label}
                  id={optionId(command)}
                  role="option"
                  aria-selected={command === active}
                  aria-disabled={command.disabled || undefined}
                  className={cn(
                    "flex min-h-7 cursor-default items-center gap-4 rounded-lg px-2 py-1 text-[0.8125rem] select-none",
                    command === active && "bg-zinc-700",
                    command.disabled && "opacity-50",
                  )}
                  onPointerMove={() => {
                    if (!command.disabled) setActiveLabel(command.label);
                  }}
                  onClick={() => {
                    if (!command.disabled) pick(command);
                  }}
                >
                  {t(command.label)}
                  {command.shortcut && (
                    <span className="ml-auto text-[0.6875rem] whitespace-nowrap text-zinc-400">
                      {formatShortcut(command.shortcut)}
                    </span>
                  )}
                </div>
              ))}
              {!shown.length && (
                <p className="px-2 py-6 text-center text-[0.8125rem] text-zinc-400">
                  {t("commandPalette.empty")}
                </p>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>
      <input
        id={fileInputId}
        type="file"
        accept="image/*,video/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          // Reset so picking the same file again still fires `change`.
          e.currentTarget.value = "";
          if (files.length) onUploadFiles(files);
        }}
      />
    </>
  );
}
