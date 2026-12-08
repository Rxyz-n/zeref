import { isMediaType, isTextField, withMediaType } from "@/lib/dom";
import { matchesShortcut, SHORTCUTS } from "@/lib/shortcuts";

import type { ArrangeCommands } from "./arrange-commands";
import type { BoardContext } from "./board-context";
import { BoardImage } from "./board-image";
import type { Clipboard } from "./clipboard";
import type { Point } from "./geometry";
import { childrenOf } from "./groups";
import type { PlaybackCommands } from "./playback";
import type { StructureCommands } from "./structure-commands";
import type { StyleCommands } from "./style-commands";
import { ZOOM_STEP } from "./viewport";

// The board's keyboard shortcuts, and paste. Each handler leaves the keys
// it doesn't take to the ones after it, so their order matters.
export function setupKeys(
  ctx: BoardContext,
  // Whether the board's shortcuts wait: cropping, or editing text.
  keysBusy: () => boolean,
  isEditingText: () => boolean,
  // Last pointer position over the board, in client coordinates.
  pointer: () => Point | null,
  view: {
    undo: () => void;
    redo: () => void;
    // Zooms around the center of the screen to `zoom` of the current zoom.
    zoomCenter: (zoom: (from: number) => number) => void;
    fitAll: () => void;
    fitSelection: () => void;
    selectAll: () => void;
    selectItems: (ids: string[]) => void;
    // `ids` without those in a group that is among them.
    outermost: (ids: Iterable<string>) => string[];
  },
  {
    removeSelected,
    stepSelected,
    reorderSelected,
    groupSelected,
    ungroupSelected,
  }: StructureCommands,
  {
    flipSelected,
    nudge,
    arrangeSelected,
    layoutSelected,
    matchHeightSelected,
  }: ArrangeCommands,
  style: StyleCommands,
  { copySelected, pasteClipboard, duplicateSelected }: Clipboard,
  { selectedPlayable, setPlaying, setMuted, stepFrame }: PlaybackCommands,
) {
  const {
    images,
    groups,
    selected,
    signal,
    selectionIds,
    parentOf,
    updateHover,
    isPressed,
  } = ctx;
  const {
    undo,
    redo,
    zoomCenter,
    fitAll,
    fitSelection,
    selectAll,
    selectItems,
    outermost,
  } = view;
  window.addEventListener(
    "keydown",
    (e) => {
      // Zoom keys override the browser's page zoom. Select all
      // takes every item, or every item of the group the selection is
      // in; undo and redo use the board history.
      const isUndo = matchesShortcut(e, SHORTCUTS.undo);
      if (isUndo || matchesShortcut(e, SHORTCUTS.redo)) {
        // Text fields keep their own undo.
        if (isTextField(e.target) || isEditingText()) return;
        e.preventDefault();
        if (isUndo) undo();
        else redo();
        return;
      }
      if (matchesShortcut(e, SHORTCUTS.zoomIn)) {
        e.preventDefault();
        zoomCenter((zoom) => zoom * ZOOM_STEP);
      } else if (matchesShortcut(e, SHORTCUTS.zoomOut)) {
        e.preventDefault();
        zoomCenter((zoom) => zoom / ZOOM_STEP);
      } else if (matchesShortcut(e, SHORTCUTS.selectAll)) {
        // Text fields keep their own select all.
        if (isTextField(e.target)) return;
        // Stop the browser from selecting the page's text.
        e.preventDefault();
        selectAll();
      }
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (!matchesShortcut(e, SHORTCUTS.delete)) return;
      if (isTextField(e.target) || keysBusy()) return;
      if (!selected.size || e.repeat) return;
      e.preventDefault();
      removeSelected();
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (!matchesShortcut(e, SHORTCUTS.opacity)) return;
      if (isTextField(e.target) || keysBusy()) return;
      // Held keys would read as typing the digit twice.
      if (!selected.size || e.repeat) return;
      e.preventDefault();
      // A drag in progress would commit over it, like undo.
      if (isPressed()) return;
      style.typeOpacity(Number(e.code.at(-1)), e.timeStamp);
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      const vertical = matchesShortcut(e, SHORTCUTS.flipSelectionVertical);
      if (!vertical && !matchesShortcut(e, SHORTCUTS.flipSelection)) return;
      if (isTextField(e.target) || keysBusy()) return;
      // Held keys would flip back and forth.
      if (!selected.size || e.repeat) return;
      e.preventDefault();
      // A drag in progress would commit over it, like undo.
      if (isPressed()) return;
      flipSelected(vertical);
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (!matchesShortcut(e, SHORTCUTS.nudge)) return;
      // Menus, selects and text fields move their own focus or caret. A
      // layout group takes the plain arrow keys for a child it moves in
      // its rows.
      if (e.defaultPrevented || isTextField(e.target)) return;
      if (keysBusy() || !selected.size) return;
      e.preventDefault();
      // A drag in progress would commit over it, like undo.
      if (isPressed()) return;
      nudge(e.code, e.shiftKey, e.repeat);
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      const toFront = matchesShortcut(e, SHORTCUTS.bringToFront);
      if (!toFront && !matchesShortcut(e, SHORTCUTS.sendToBack)) return;
      if (isTextField(e.target) || keysBusy()) return;
      if (!selected.size) return;
      e.preventDefault();
      // A drag in progress would commit over it, like undo.
      if (isPressed()) return;
      reorderSelected(toFront);
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      const forward = matchesShortcut(e, SHORTCUTS.bringForward);
      if (!forward && !matchesShortcut(e, SHORTCUTS.sendBackward)) return;
      if (isTextField(e.target) || keysBusy()) return;
      if (!selected.size) return;
      // Also stops the browser's back and forward on macOS (⌘ [ and ⌘ ]).
      e.preventDefault();
      // A drag in progress would commit over it, like undo.
      if (isPressed()) return;
      stepSelected(forward);
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (!matchesShortcut(e, SHORTCUTS.group)) return;
      if (isTextField(e.target)) return;
      // Even with nothing to group: the browser would find in the page.
      e.preventDefault();
      // A drag in progress would commit over it, like undo.
      if (keysBusy() || isPressed() || e.repeat) return;
      if (selected.size) groupSelected();
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (!matchesShortcut(e, SHORTCUTS.ungroup)) return;
      if (isTextField(e.target)) return;
      // Even with nothing to ungroup: the browser would find the
      // previous match.
      e.preventDefault();
      // A drag in progress would commit over it, like undo.
      if (keysBusy() || isPressed() || e.repeat) return;
      ungroupSelected();
    },
    { signal },
  );
  // As in Figma: Enter selects the children of each selected group in
  // its place; Shift Enter selects the group each selected item is
  // in. Other selected items stay selected.
  window.addEventListener(
    "keydown",
    (e) => {
      const toParent = matchesShortcut(e, SHORTCUTS.selectParent);
      if (!toParent && !matchesShortcut(e, SHORTCUTS.selectChildren)) {
        return;
      }
      // Not an Enter a menu took.
      if (e.defaultPrevented || isTextField(e.target)) return;
      if (keysBusy() || isPressed()) return;
      const units = [...selectionIds()];
      if (toParent) {
        if (units.every((id) => parentOf(id) === null)) return;
        selectItems(outermost(units.map((id) => parentOf(id) ?? id)));
      } else {
        if (!units.some((id) => groups.has(id))) return;
        const children = childrenOf(images, groups);
        selectItems(
          units.flatMap((id) =>
            groups.has(id) ? (children.get(id) ?? []) : [id],
          ),
        );
      }
      e.preventDefault();
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      const tight = matchesShortcut(e, SHORTCUTS.arrangeTight);
      if (!tight && !matchesShortcut(e, SHORTCUTS.arrange)) return;
      if (isTextField(e.target)) return;
      // Even with nothing to arrange: the browser would print the page.
      e.preventDefault();
      // A drag in progress would commit over it, like undo.
      if (keysBusy() || isPressed() || e.repeat) return;
      arrangeSelected(tight);
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (!matchesShortcut(e, SHORTCUTS.layoutGroup)) return;
      if (isTextField(e.target)) return;
      e.preventDefault();
      // A drag in progress would commit over it, like undo.
      if (keysBusy() || isPressed() || e.repeat) return;
      layoutSelected();
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (!matchesShortcut(e, SHORTCUTS.matchHeight)) return;
      if (isTextField(e.target) || keysBusy()) return;
      e.preventDefault();
      // A drag in progress would commit over it, like undo.
      if (isPressed() || e.repeat) return;
      matchHeightSelected(pointer());
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (!matchesShortcut(e, SHORTCUTS.togglePlayback)) return;
      if (isTextField(e.target) || keysBusy() || e.repeat) return;
      const targets = selectedPlayable();
      if (!targets.length) return;
      e.preventDefault();
      // Plays them all unless all are playing, like grayscale.
      setPlaying(targets.some((image) => !image.isPlaying));
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (!matchesShortcut(e, SHORTCUTS.toggleMute)) return;
      if (isTextField(e.target) || keysBusy() || e.repeat) return;
      const targets = [...selected].filter(
        (image) => image instanceof BoardImage && image.asset.kind === "video",
      ) as BoardImage[];
      if (!targets.length) return;
      e.preventDefault();
      // Turns the sound on for all unless all have it, like grayscale.
      setMuted(targets.every((image) => !image.muted));
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      const delta = matchesShortcut(e, SHORTCUTS.previousFrame)
        ? -1
        : matchesShortcut(e, SHORTCUTS.nextFrame)
          ? 1
          : 0;
      if (!delta || isTextField(e.target) || keysBusy()) return;
      if (!selectedPlayable().length) return;
      e.preventDefault();
      // Held down, it keeps stepping.
      stepFrame(delta);
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      const isCopy = matchesShortcut(e, SHORTCUTS.copy);
      const isCut = matchesShortcut(e, SHORTCUTS.cut);
      if (!isCopy && !isCut) return;
      // Text fields keep their own clipboard.
      if (isTextField(e.target) || keysBusy()) return;
      // Nothing to do: leave the key to the browser.
      if (!selected.size) return;
      e.preventDefault();
      // A drag in progress would commit over cut, like undo.
      if (isPressed() && isCut) return;
      copySelected();
      if (isCut) removeSelected();
    },
    { signal },
  );
  // Ctrl/⌘ V is handled on the paste event, not keydown, since only it
  // reads the system clipboard without asking. Canceling the keydown
  // would cancel it.
  window.addEventListener(
    "paste",
    (e) => {
      // Text fields keep their own clipboard.
      if (isTextField(e.target) || keysBusy()) return;
      const files = [...(e.clipboardData?.files ?? [])]
        .map(withMediaType)
        .filter((file) => isMediaType(file.type));
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (pasteClipboard(files, text, pointer())) e.preventDefault();
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (!matchesShortcut(e, SHORTCUTS.duplicate)) return;
      if (isTextField(e.target)) return;
      // Even with nothing to duplicate: the browser would bookmark the
      // page.
      e.preventDefault();
      // A drag in progress would commit over it, like undo.
      if (keysBusy() || isPressed() || !selected.size) return;
      duplicateSelected();
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      // Figma's zoom keys: zoom to 100%, fit every image, fit the
      // selection. Text fields keep the keys that type a character.
      if (isTextField(e.target) && !e.ctrlKey && !e.metaKey) return;
      if (matchesShortcut(e, SHORTCUTS.zoomTo100)) {
        zoomCenter(() => 1);
      } else if (matchesShortcut(e, SHORTCUTS.zoomToFit)) {
        fitAll();
      } else if (matchesShortcut(e, SHORTCUTS.zoomToSelection)) {
        fitSelection();
      } else return;
      updateHover();
      e.preventDefault();
    },
    { signal },
  );
}
