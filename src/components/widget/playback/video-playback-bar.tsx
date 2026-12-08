import { FastForward as IconForward } from "pulsoicon-react/icons/fast-forward";
import { Pause as IconPause } from "pulsoicon-react/icons/pause";
import { Play as IconPlay } from "pulsoicon-react/icons/play";
import { Repeat as IconLoop } from "pulsoicon-react/icons/repeat";
import { Rewind as IconBack } from "pulsoicon-react/icons/rewind";
import { Volume2 as IconSound } from "pulsoicon-react/icons/volume-2";
import { VolumeX as IconMuted } from "pulsoicon-react/icons/volume-x";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/overlay/popover";
import { SpeedPopover } from "@/components/widget/playback/speed-popover";
import { ToolbarButton } from "@/components/widget/toolbar/toolbar-button";
import { formatShortcut, SHORTCUTS } from "@/lib/shortcuts";
import { useBoardStore } from "@/stores/board";

// How long the volume stays open after the pointer leaves the sound button
// or the volume, in ms: time to cross the gap between them.
const VOLUME_CLOSE_DELAY = 150;

// `seconds` as mm:ss, or hh:mm:ss with `hours` (videos an hour long or more,
// so the time played has the length's form from the start); whole seconds,
// rounded down as video players do.
function formatTime(seconds: number, hours: boolean) {
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  const ms = `${pad(m)}:${pad(total % 60)}`;
  return hours ? `${pad(h)}:${ms}` : ms;
}

// Playback bar of the selected video, under it: a seek bar, then speed,
// 5 seconds back, play or pause, 5 seconds forward, time played / length,
// sound off or on (volume on hover), loop. Placed by the canvas as the GIF's bar is; as wide
// as its element, wider when long times need it.
export function VideoPlaybackBar() {
  const { t } = useTranslation();
  const canvas = useBoardStore((s) => s.canvas);
  const reported = useBoardStore((s) => s.playback);
  // GIFs have their own bar.
  const playback = reported?.kind === "video" ? reported : null;
  const [speedOpen, setSpeedOpen] = useState(false);
  // Closes the popover with the bar, so it doesn't show again with it.
  if (!playback && speedOpen) setSpeedOpen(false);
  // Whether the video played when the seek bar was pressed: paused while
  // dragging, it plays again on release.
  const resumeRef = useRef(false);
  const barRef = useRef<HTMLDivElement>(null);
  // The volume shows while the pointer is over the sound button or it.
  const [volumeOpen, setVolumeOpen] = useState(false);
  const volumeCloseRef = useRef(0);
  if (!playback && volumeOpen) setVolumeOpen(false);
  const hoverVolume = (hovered: boolean) => {
    window.clearTimeout(volumeCloseRef.current);
    if (hovered) setVolumeOpen(true);
    else {
      volumeCloseRef.current = window.setTimeout(
        () => setVolumeOpen(false),
        VOLUME_CLOSE_DELAY,
      );
    }
  };

  if (!playback) return null;
  const { duration } = playback;
  const hours = duration !== null && duration >= 3600;
  // Muted shows as nothing, as the sound button does.
  const volume = playback.muted ? 0 : playback.volume;
  // Sets the volume from where the pointer is along the volume, from the
  // bottom.
  const setVolumeTo = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (rect.bottom - e.clientY) / rect.height;
    canvas?.setVolume(Math.min(1, Math.max(0, ratio)));
  };
  // Seeks to where the pointer is along the seek bar.
  const seekTo = (e: React.PointerEvent<HTMLDivElement>) => {
    if (duration === null) return;
    // Scaled with the bar: the rect is too, so the ratio holds.
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    canvas?.seekTime(Math.min(1, Math.max(0, ratio)) * duration);
  };
  const endSeek = () => {
    if (resumeRef.current) canvas?.setPlaying(true);
    resumeRef.current = false;
  };
  const progress =
    duration === null || duration === 0
      ? 0
      : Math.min(1, playback.time / duration);
  return createPortal(
    <div
      ref={barRef}
      className="pointer-events-auto absolute top-0 left-1/2 flex w-max min-w-full -translate-x-1/2 flex-col rounded-lg border border-zinc-700 bg-zinc-800 px-1 pb-1 shadow-lg shadow-zinc-950/80"
    >
      {/* Not in the tab order, as the GIF's frames: , and . seek. Length
          unknown (some recorded WebM): shown empty and inert until the
          video knows it. */}
      <div
        role="slider"
        aria-label={t("board.playback.seek")}
        aria-valuemin={0}
        aria-valuemax={duration ?? 0}
        aria-valuenow={playback.time}
        aria-valuetext={
          duration === null
            ? formatTime(playback.time, hours)
            : `${formatTime(playback.time, hours)} / ${formatTime(duration, hours)}`
        }
        aria-disabled={duration === null}
        className="relative mx-2 flex h-7 touch-none items-center"
        onPointerDown={(e) => {
          if (e.button !== 0 || duration === null) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          resumeRef.current = playback.playing;
          if (playback.playing) canvas?.setPlaying(false);
          seekTo(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) seekTo(e);
        }}
        onPointerUp={endSeek}
        onPointerCancel={endSeek}
      >
        <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-600">
          <div
            className="h-full bg-iris-400"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
        {duration !== null && (
          <div
            className="absolute top-1/2 size-3 -translate-1/2 rounded-full bg-iris-400"
            style={{ left: `${progress * 100}%` }}
          />
        )}
      </div>
      <div className="flex items-center gap-0.5">
        <SpeedPopover
          speed={playback.speed}
          anchor={playback.anchor}
          open={speedOpen}
          onOpenChange={setSpeedOpen}
        />
        <ToolbarButton
          className="size-8 [&_svg:not([class*='size-'])]:size-5"
          tooltip={t("board.playback.skipBack")}
          shortcut={formatShortcut(SHORTCUTS.previousFrame)}
          onClick={() => canvas?.stepFrame(-1)}
        >
          <IconBack animated={false} solid />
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
          tooltip={t("board.playback.skipForward")}
          shortcut={formatShortcut(SHORTCUTS.nextFrame)}
          onClick={() => canvas?.stepFrame(1)}
        >
          <IconForward animated={false} solid />
        </ToolbarButton>
        {/* Length unknown (some recorded WebM): time played only. */}
        <span className="mx-1 flex h-7 items-center rounded-full bg-zinc-700 px-3 font-mono text-[0.8125rem] whitespace-nowrap text-zinc-100 tabular-nums select-none">
          {formatTime(playback.time, hours)}
          {duration !== null && ` / ${formatTime(duration, hours)}`}
        </span>
        {/* Click turns the sound off or on; hover shows the volume above,
            so it is an anchor, not a trigger. */}
        <Popover open={volumeOpen} onOpenChange={setVolumeOpen}>
          <PopoverAnchor asChild>
            <ToolbarButton
              className="ml-auto size-8 [&_svg:not([class*='size-'])]:size-5"
              tooltip={t(
                playback.muted
                  ? "board.playback.unmute"
                  : "board.playback.mute",
              )}
              shortcut={formatShortcut(SHORTCUTS.toggleMute)}
              // Hides the tooltip, which would cover the volume, and keeps
              // the button highlighted, as popover triggers are.
              data-state={volumeOpen ? "open" : "closed"}
              onPointerEnter={() => hoverVolume(true)}
              onPointerLeave={() => hoverVolume(false)}
              onClick={() => canvas?.setMuted(!playback.muted)}
            >
              {playback.muted ? (
                <IconMuted animated={false} solid className="scale-95" />
              ) : (
                <IconSound animated={false} solid className="scale-95" />
              )}
            </ToolbarButton>
          </PopoverAnchor>
          <PopoverContent
            aria-label={t("board.playback.volume")}
            side="top"
            sideOffset={4}
            // As the speeds: in the bar's element, to scale with the bar.
            container={playback.anchor}
            // Opened by hover: focus stays where it is.
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
            // Clicking the sound button under it keeps it open.
            onInteractOutside={(e) => {
              if (barRef.current?.contains(e.target as Node)) {
                e.preventDefault();
              }
            }}
            onPointerEnter={() => hoverVolume(true)}
            onPointerLeave={() => hoverVolume(false)}
            className="pointer-events-auto w-auto p-1"
          >
            {/* As the seek bar: not in the tab order, M turns the sound off
                or on. Pointer capture keeps it open while dragging out. */}
            <div
              role="slider"
              aria-label={t("board.playback.volume")}
              aria-orientation="vertical"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(volume * 100)}
              aria-valuetext={`${Math.round(volume * 100)}%`}
              className="relative flex h-24 w-6 touch-none justify-center"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                setVolumeTo(e);
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  setVolumeTo(e);
                }
              }}
            >
              <div className="relative my-1.5 w-1 overflow-hidden rounded-full bg-zinc-600">
                <div
                  className="absolute inset-x-0 bottom-0 bg-zinc-100"
                  style={{ height: `${volume * 100}%` }}
                />
              </div>
              <div
                className="absolute left-1/2 size-3 -translate-x-1/2 translate-y-1/2 rounded-full bg-zinc-100"
                // Within the track's 6 px margins, as the fill.
                style={{
                  bottom: `calc(0.375rem + ${volume} * (100% - 0.75rem))`,
                }}
              />
            </div>
          </PopoverContent>
        </Popover>
        <ToolbarButton
          className="size-8 [&_svg:not([class*='size-'])]:size-5"
          tooltip={t("board.playback.loop")}
          active={playback.loop}
          aria-pressed={playback.loop}
          onClick={() => canvas?.setLoop(!playback.loop)}
        >
          <IconLoop animated={false} solid={playback.loop} />
        </ToolbarButton>
      </div>
    </div>,
    playback.anchor,
  );
}
