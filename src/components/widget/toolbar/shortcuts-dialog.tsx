import { CircleQuestionMark as IconHelp } from "pulsoicon-react/icons/circle-question-mark";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/overlay/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { isTextField } from "@/lib/dom";
import { isMiniSupported } from "@/lib/mini-window";
import {
  formatShortcut,
  matchesShortcut,
  SHORTCUTS,
  type Shortcut,
} from "@/lib/shortcuts";

import { ToolbarButton } from "./toolbar-button";

// Groups of the list, in reading order within each column.
type GroupId =
  | "general"
  | "edit"
  | "selection"
  | "arrange"
  | "layoutGroup"
  | "view"
  | "text"
  | "playback";

// Groups set by hand into columns of about even height, so each group's top
// line can skip the first group of a column. CSS columns can't tell where a
// column starts. Below `sm` the two-column layout stacks into one.
const LAYOUTS: { className: string; columns: GroupId[][] }[] = [
  {
    className: "hidden lg:grid lg:grid-cols-3",
    columns: [
      ["general", "edit", "text"],
      ["selection", "arrange", "layoutGroup"],
      ["view", "playback"],
    ],
  },
  {
    className: "grid sm:grid-cols-2 lg:hidden",
    columns: [
      ["general", "edit", "text", "selection"],
      ["arrange", "layoutGroup", "view", "playback"],
    ],
  },
];

export interface ShortcutsDialogProps {
  // Held by the toolbar, so the command palette can open it too.
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Toolbar button that opens the list of every keyboard shortcut, also opened
// with "?".
export function ShortcutsDialog({ open, onOpenChange }: ShortcutsDialogProps) {
  const { t } = useTranslation();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!matchesShortcut(e, SHORTCUTS.shortcutsPanel)) return;
      if (isTextField(e.target)) return;
      e.preventDefault();
      onOpenChange(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onOpenChange]);

  const groups: Record<GroupId, [string, [string, Shortcut | Shortcut[]][]]> = {
    general: [
      t("shortcuts.general"),
      [
        [t("toolbar.uploadFile"), SHORTCUTS.uploadFile],
        [t("toolbar.undo"), SHORTCUTS.undo],
        [t("toolbar.redo"), SHORTCUTS.redo],
        [t("shortcuts.title"), SHORTCUTS.shortcutsPanel],
        [t("commandPalette.title"), SHORTCUTS.commandPalette],
      ],
    ],
    edit: [
      t("toolbar.edit"),
      [
        [t("toolbar.copy"), SHORTCUTS.copy],
        [t("shortcuts.cut"), SHORTCUTS.cut],
        [t("toolbar.paste"), SHORTCUTS.paste],
        [t("toolbar.duplicate"), SHORTCUTS.duplicate],
        [t("toolbar.delete"), SHORTCUTS.delete],
        [t("toolbar.group"), SHORTCUTS.group],
        [t("toolbar.ungroup"), SHORTCUTS.ungroup],
      ],
    ],
    selection: [
      t("shortcuts.selection"),
      [
        [t("toolbar.selectAll"), SHORTCUTS.selectAll],
        [t("shortcuts.selectChildren"), SHORTCUTS.selectChildren],
        [t("shortcuts.selectParent"), SHORTCUTS.selectParent],
        [t("shortcuts.nudge"), { ...SHORTCUTS.nudge, shift: false }],
        [t("shortcuts.nudgeFarther"), { ...SHORTCUTS.nudge, shift: true }],
        [t("toolbar.flipHorizontal"), SHORTCUTS.flipSelection],
        [t("toolbar.flipVertical"), SHORTCUTS.flipSelectionVertical],
        [t("shortcuts.opacity"), SHORTCUTS.opacity],
      ],
    ],
    arrange: [
      t("shortcuts.arrange"),
      [
        [t("toolbar.bringToFront"), SHORTCUTS.bringToFront],
        [t("shortcuts.bringForward"), SHORTCUTS.bringForward],
        [t("shortcuts.sendBackward"), SHORTCUTS.sendBackward],
        [t("toolbar.sendToBack"), SHORTCUTS.sendToBack],
        [t("toolbar.arrange"), SHORTCUTS.arrange],
        [t("toolbar.arrangeTight"), SHORTCUTS.arrangeTight],
        [t("toolbar.matchHeight"), SHORTCUTS.matchHeight],
      ],
    ],
    layoutGroup: [
      t("toolbar.layoutGroup"),
      [
        [t("toolbar.layoutGroup"), SHORTCUTS.layoutGroup],
        // The layout keys share the nudge's arrows, shown as one row.
        [t("shortcuts.layoutMove"), { ...SHORTCUTS.nudge, shift: false }],
        [t("shortcuts.layoutGapDown"), SHORTCUTS.layoutGapDown],
        [t("shortcuts.layoutGapUp"), SHORTCUTS.layoutGapUp],
      ],
    ],
    view: [
      t("toolbar.view"),
      [
        [t("toolbar.zoomIn"), SHORTCUTS.zoomIn],
        [t("toolbar.zoomOut"), SHORTCUTS.zoomOut],
        [t("toolbar.zoomTo100"), SHORTCUTS.zoomTo100],
        [t("toolbar.zoomToFit"), SHORTCUTS.zoomToFit],
        [t("toolbar.zoomToSelection"), SHORTCUTS.zoomToSelection],
        [t("toolbar.flipCanvas"), SHORTCUTS.flipCanvas],
        [t("toolbar.grayscale"), SHORTCUTS.grayscale],
        [t("grid.show"), SHORTCUTS.toggleGrid],
        [t("grid.snap"), SHORTCUTS.toggleSnap],
        [t("board.hierarchy"), SHORTCUTS.toggleHierarchy],
        ...(isMiniSupported
          ? [
              [t("toolbar.miniMode"), SHORTCUTS.miniMode] satisfies [
                string,
                Shortcut,
              ],
            ]
          : []),
      ],
    ],
    text: [
      t("toolbar.textTool"),
      [
        [t("toolbar.textTool"), SHORTCUTS.textTool],
        [t("toolbar.editText"), SHORTCUTS.editText],
      ],
    ],
    playback: [
      t("shortcuts.playback"),
      [
        [t("shortcuts.playPause"), SHORTCUTS.togglePlayback],
        [t("shortcuts.previousFrame"), SHORTCUTS.previousFrame],
        [t("shortcuts.nextFrame"), SHORTCUTS.nextFrame],
        [t("shortcuts.toggleMute"), SHORTCUTS.toggleMute],
      ],
    ],
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <ToolbarButton
          tooltip={t("shortcuts.title")}
          shortcut={formatShortcut(SHORTCUTS.shortcutsPanel)}
        >
          <IconHelp animated={false} />
        </ToolbarButton>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        // The list scrolls when the window is too short for it.
        className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-4xl"
      >
        <DialogHeader>
          <DialogTitle>{t("shortcuts.title")}</DialogTitle>
        </DialogHeader>
        <div className="-mx-6 overflow-y-auto px-6">
          {LAYOUTS.map(({ className, columns }) => (
            <div key={className} className={cn("gap-x-8", className)}>
              {columns.map((ids, i) => (
                <div
                  key={ids[0]}
                  // The first group of a column has no line on top. Stacked
                  // below `sm`, only the first column's first group.
                  className={
                    i === 0
                      ? "*:first:border-transparent"
                      : "sm:*:first:border-transparent"
                  }
                >
                  {ids.map((id) => {
                    const [title, rows] = groups[id];
                    return (
                      <section
                        key={id}
                        // A transparent line keeps the titles in line.
                        className="mb-3 border-t border-dashed border-zinc-700 pt-3"
                      >
                        <h3 className="mb-1 text-[0.8125rem] font-semibold">
                          {title}
                        </h3>
                        <dl>
                          {rows.map(([label, shortcut]) => (
                            <div
                              key={label}
                              className="flex min-h-6 items-center gap-4 text-[0.8125rem]"
                            >
                              <dt>{label}</dt>
                              <dd className="ml-auto text-right text-[0.6875rem] whitespace-nowrap text-zinc-400">
                                {[shortcut]
                                  .flat()
                                  .map(formatShortcut)
                                  .join(", ")}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </section>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button size="lg">{t("shortcuts.done")}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
