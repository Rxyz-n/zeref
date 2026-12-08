import { Film as IconFrames } from "pulsoicon-react/icons/film";
import { Pause as IconPause } from "pulsoicon-react/icons/pause";
import { Play as IconPlay } from "pulsoicon-react/icons/play";
import { Repeat as IconLoop } from "pulsoicon-react/icons/repeat";
import { SkipBack as IconPrevious } from "pulsoicon-react/icons/skip-back";
import { SkipForward as IconNext } from "pulsoicon-react/icons/skip-forward";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { frameThumbs } from "@/canvas/image-asset";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/overlay/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SpeedPopover } from "@/components/widget/playback/speed-popover";
import { ToolbarButton } from "@/components/widget/toolbar/toolbar-button";
import { cn } from "@/lib/cn";
import { formatShortcut, SHORTCUTS } from "@/lib/shortcuts";
import { useBoardStore } from "@/stores/board";

// Height of the frames' thumbnails as decoded, in px: twice the 64 px they
// show at, for sharp ones on HiDPI screens.
const THUMB_HEIGHT = 128;

// Playback bar of the selected GIF, under it: speed, step one frame back,
// play or pause, step one frame forward, loop, and a strip of every frame to
// go to one. The canvas places, sizes and scales the element it renders
// into; the bar sits centered in it.
export function GifPlaybackBar() {
  const { t } = useTranslation();
  const canvas = useBoardStore((s) => s.canvas);
  const reported = useBoardStore((s) => s.playback);
  // Videos have their own bar.
  const playback = reported?.kind === "animated" ? reported : null;
  const [speedOpen, setSpeedOpen] = useState(false);
  const [framesOpen, setFramesOpen] = useState(false);
  // Closes the popovers with the bar, so they don't show again with it.
  if (!playback && speedOpen) setSpeedOpen(false);
  if (!playback && framesOpen) setFramesOpen(false);
  // Blob URLs of the frames' thumbnails decoded so far, and the file they
  // are of.
  const [thumbs, setThumbs] = useState<{ source: Blob; urls: string[] }>();
  const source = playback?.source;
  const frameCount = playback?.frameCount;
  const frame = playback?.frame;
  const urls = thumbs && thumbs.source === source ? thumbs.urls : [];
  const barRef = useRef<HTMLDivElement>(null);
  // The strip's scrolling viewport, and the row of frames in it.
  const stripRef = useRef<HTMLDivElement | null>(null);
  const framesRef = useRef<HTMLDivElement>(null);

  // While the strip is open, decodes the thumbnails one by one, showing
  // each as it comes.
  useEffect(() => {
    if (!framesOpen || !source || !frameCount) return;
    let cancelled = false;
    const decoded: string[] = [];
    void (async () => {
      try {
        for await (const blob of frameThumbs(
          source,
          frameCount,
          THUMB_HEIGHT,
        )) {
          if (cancelled) break;
          decoded.push(URL.createObjectURL(blob));
          setThumbs({ source, urls: [...decoded] });
        }
      } catch {
        // A broken frame: keep the ones before it.
      }
    })();
    return () => {
      cancelled = true;
      for (const url of decoded) URL.revokeObjectURL(url);
      // Opened again, the same file must not show revoked URLs.
      setThumbs(undefined);
    };
  }, [framesOpen, source, frameCount]);

  // Keeps the frame shown in view in the strip, e.g. while playing.
  useEffect(() => {
    const strip = stripRef.current;
    const thumb =
      frame === undefined ? null : framesRef.current?.children[frame];
    if (!strip || !(thumb instanceof HTMLElement)) return;
    const left = thumb.offsetLeft;
    const right = left + thumb.offsetWidth;
    if (left < strip.scrollLeft) strip.scrollLeft = left;
    else if (right > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = right - strip.clientWidth;
    }
  }, [frame, thumbs]);

  // The wheel scrolls the strip, instead of zooming the board as over the
  // rest of the bar. Pinching (ctrlKey) still zooms. A ref callback, as the
  // popover mounts its content a render after opening; stable, so it doesn't
  // reattach on every frame.
  const setStrip = useCallback((strip: HTMLDivElement | null) => {
    stripRef.current = strip;
    if (!strip) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();
      strip.scrollLeft += e.deltaX || e.deltaY;
    };
    strip.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      strip.removeEventListener("wheel", onWheel);
      stripRef.current = null;
    };
  }, []);

  if (!playback) return null;
  return createPortal(
    <div
      ref={barRef}
      className="pointer-events-auto absolute top-0 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-zinc-700 bg-zinc-800 p-1 shadow-lg shadow-zinc-950/80"
    >
      <SpeedPopover
        speed={playback.speed}
        anchor={playback.anchor}
        open={speedOpen}
        onOpenChange={(open) => {
          setSpeedOpen(open);
          // One popover at a time: they open at the same place.
          if (open) setFramesOpen(false);
        }}
      />
      <ToolbarButton
        className="size-8 [&_svg:not([class*='size-'])]:size-5"
        tooltip={t("board.playback.previousFrame")}
        shortcut={formatShortcut(SHORTCUTS.previousFrame)}
        onClick={() => canvas?.stepFrame(-1)}
      >
        <IconPrevious animated={false} solid />
      </ToolbarButton>
      <ToolbarButton
        className="size-8 [&_svg:not([class*='size-'])]:size-5"
        tooltip={t(
          playback.playing ? "board.playback.pause" : "board.playback.play",
        )}
        shortcut={formatShortcut(SHORTCUTS.togglePlayback)}
        onClick={() => canvas?.setPlaying(!playback.playing)}
      >
        {playback.playing ? (
          <IconPause animated={false} solid />
        ) : (
          <IconPlay animated={false} solid />
        )}
      </ToolbarButton>
      <ToolbarButton
        className="size-8 [&_svg:not([class*='size-'])]:size-5"
        tooltip={t("board.playback.nextFrame")}
        shortcut={formatShortcut(SHORTCUTS.nextFrame)}
        onClick={() => canvas?.stepFrame(1)}
      >
        <IconNext animated={false} solid />
      </ToolbarButton>
      <ToolbarButton
        className="size-8 [&_svg:not([class*='size-'])]:size-5"
        tooltip={t("board.playback.loop")}
        active={playback.loop}
        aria-pressed={playback.loop}
        onClick={() => canvas?.setLoop(!playback.loop)}
      >
        <IconLoop animated={false} solid={playback.loop} />
      </ToolbarButton>
      <Popover open={framesOpen} onOpenChange={setFramesOpen}>
        <PopoverTrigger asChild>
          <ToolbarButton
            className="size-8 [&_svg:not([class*='size-'])]:size-5"
            tooltip={t("board.playback.frames")}
          >
            <IconFrames animated={false} />
          </ToolbarButton>
        </PopoverTrigger>
        <PopoverContent
          aria-label={t("board.playback.frames")}
          side="bottom"
          // As the speeds: in the bar's element, to scale with the bar.
          container={playback.anchor}
          // Stays open while the bar's other buttons play or step, to watch
          // the frames go by. Its own button still closes it.
          onInteractOutside={(e) => {
            if (barRef.current?.contains(e.target as Node)) e.preventDefault();
          }}
          // Closed by the speeds opening, it must not take focus back to its
          // button: out of the speeds, that would close them.
          onCloseAutoFocus={(e) => {
            if (speedOpen) e.preventDefault();
          }}
          className="pointer-events-auto w-auto max-w-80 overflow-hidden px-2 py-0"
        >
          <ScrollArea
            orientation="horizontal"
            viewportRef={setStrip}
            className="py-2"
          >
            <div ref={framesRef} className="relative flex w-max gap-0.5">
              {urls.map((url, index) => (
                // Not in the tab order: , and . step through the frames.
                <button
                  key={url}
                  type="button"
                  tabIndex={-1}
                  aria-label={t("board.playback.frame", { index: index + 1 })}
                  aria-pressed={index === playback.frame}
                  onClick={() => canvas?.seekFrame(index)}
                  className={cn(
                    "relative h-16 shrink-0 cursor-default overflow-hidden rounded-sm",
                    index === playback.frame &&
                      "outline-2 -outline-offset-2 outline-iris-400",
                  )}
                >
                  <img
                    src={url}
                    alt=""
                    draggable={false}
                    className="h-full w-auto"
                  />
                  <span
                    // The button's label already says it.
                    aria-hidden
                    className="absolute right-0.5 bottom-0.5 rounded-sm bg-zinc-900/80 px-1 font-mono text-[0.6875rem] text-zinc-100 tabular-nums"
                  >
                    {index + 1}
                  </span>
                </button>
              ))}
            </div>
          </ScrollArea>
        </PopoverContent>
      </Popover>
    </div>,
    playback.anchor,
  );
}
