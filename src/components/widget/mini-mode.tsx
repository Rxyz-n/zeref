import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { isTextField } from "@/lib/dom";
import { isMiniSupported } from "@/lib/mini-window";
import { matchesShortcut, SHORTCUTS } from "@/lib/shortcuts";
import { useBoardStore } from "@/stores/board";

// Shows the board in the Mini window while it is open, where it can only be
// viewed, and covers the page meanwhile. Shift M opens and closes it.
export function MiniMode() {
  const { t } = useTranslation();
  const canvas = useBoardStore((s) => s.canvas);
  const miniWindow = useBoardStore((s) => s.miniWindow);
  const toggleMini = useBoardStore((s) => s.toggleMini);

  useEffect(() => {
    if (!isMiniSupported || miniWindow) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!matchesShortcut(e, SHORTCUTS.miniMode)) return;
      if (isTextField(e.target)) return;
      e.preventDefault();
      if (!e.repeat) toggleMini();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [miniWindow, toggleMini]);

  useEffect(() => {
    if (!canvas || !miniWindow) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    // Nothing selected: the selection doesn't show there, and black and
    // white would act on it alone.
    canvas.selectItems([]);
    canvas.showIn(miniWindow.document.body);
    // Back before the window's page goes.
    miniWindow.addEventListener(
      "pagehide",
      () => {
        canvas.showIn(null);
        useBoardStore.setState({ miniWindow: null });
      },
      { signal },
    );
    // The view's keys. Pan, zoom and fit, flip, and black and white.
    miniWindow.addEventListener(
      "keydown",
      (e) => {
        if (matchesShortcut(e, SHORTCUTS.zoomIn)) canvas.zoomIn();
        else if (matchesShortcut(e, SHORTCUTS.zoomOut)) canvas.zoomOut();
        else if (matchesShortcut(e, SHORTCUTS.zoomTo100)) canvas.zoomTo100();
        else if (matchesShortcut(e, SHORTCUTS.zoomToFit)) canvas.fitToScreen();
        else if (e.repeat) return;
        else if (matchesShortcut(e, SHORTCUTS.flipCanvas)) {
          useBoardStore.getState().toggleFlip();
        } else if (matchesShortcut(e, SHORTCUTS.grayscale)) {
          canvas.toggleGrayscale();
        } else if (matchesShortcut(e, SHORTCUTS.miniMode)) {
          miniWindow.close();
        } else return;
        e.preventDefault();
      },
      { signal },
    );
    // No browser menu, and dropped files don't open in the window.
    for (const type of ["contextmenu", "dragover", "drop"]) {
      miniWindow.addEventListener(type, (e) => e.preventDefault(), { signal });
    }
    // Here, the board's shortcuts and paste wait; Shift M closes the window.
    // The browser's own actions on the board's Ctrl/⌘ keys wait too, as on
    // the board: Ctrl A selects no page text, Ctrl + doesn't zoom the page.
    window.addEventListener(
      "keydown",
      (e) => {
        e.stopPropagation();
        if (
          (e.ctrlKey || e.metaKey) &&
          Object.values(SHORTCUTS).some((s) => matchesShortcut(e, s))
        ) {
          e.preventDefault();
        }
        if (!matchesShortcut(e, SHORTCUTS.miniMode)) return;
        e.preventDefault();
        if (!e.repeat) miniWindow.close();
      },
      { capture: true, signal },
    );
    window.addEventListener("paste", (e) => e.stopPropagation(), {
      capture: true,
      signal,
    });
    // Nor does Ctrl + wheel, or a trackpad pinch.
    window.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey) e.preventDefault();
      },
      { passive: false, signal },
    );
    return () => {
      listeners.abort();
      canvas.showIn(null);
      miniWindow.close();
    };
  }, [canvas, miniWindow]);

  if (!miniWindow) return null;
  return (
    <div className="fixed inset-0 z-50 flex cursor-default flex-col items-center justify-center gap-4 bg-zinc-900 text-zinc-100 select-none">
      <p className="text-[0.9375rem]">{t("board.miniOpen")}</p>
      <Button size="xl" onClick={() => miniWindow.close()}>
        {t("board.closeMini")}
      </Button>
    </div>
  );
}
