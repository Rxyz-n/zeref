import { BoardImage } from "./board-image";
import type { BoardItem } from "./board-item";

// Playback of the selected GIFs and videos (see BoardCanvas). Settings are
// not undo steps. `maxTextureSide` is the GPU's texture limit.
export function createPlayback(
  selected: Set<BoardItem>,
  maxTextureSide: () => number,
  requestRender: () => void,
) {
  // Animated images and videos playing or paused on a frame. They stop once
  // deselected, and on their own off screen.
  const playing = new Set<BoardImage>();
  const selectedAnimated = () =>
    [...selected].filter(
      (image) => image instanceof BoardImage && image.asset.kind === "animated",
    ) as BoardImage[];
  // Animated images and videos. For now a video larger than the GPU's
  // texture limit only shows its still frame: it couldn't be uploaded.
  const isPlayable = (image: BoardItem): image is BoardImage =>
    image instanceof BoardImage &&
    !image.isPending &&
    (image.asset.kind === "animated" ||
      (image.asset.kind === "video" &&
        Math.max(image.asset.width, image.asset.height) <= maxTextureSide()));
  const selectedPlayable = () => [...selected].filter(isPlayable);
  const setPlaying = (play: boolean) => {
    for (const image of selectedPlayable()) {
      if (play) {
        image.play(requestRender);
        playing.add(image);
      } else image.pause();
    }
    // Shows the badge, and the bar's state.
    requestRender();
  };
  // Playing videos apply it on their next frame.
  const setMuted = (muted: boolean) => {
    for (const image of selected) {
      if (!(image instanceof BoardImage) || image.asset.kind !== "video") {
        continue;
      }
      image.muted = muted;
      // Turned down to nothing: turning the sound on must be heard.
      if (!muted && image.volume === 0) image.volume = 1;
    }
    requestRender();
  };
  const stepFrame = (delta: number) => {
    for (const image of selectedPlayable()) {
      image.step(delta, requestRender);
      playing.add(image);
    }
    requestRender();
  };
  const seekFrame = (index: number) => {
    for (const image of selectedAnimated()) {
      image.seek(index, requestRender);
      playing.add(image);
    }
    requestRender();
  };
  const seekTime = (seconds: number) => {
    for (const image of selectedPlayable()) {
      if (image.asset.kind !== "video") continue;
      image.seekTime(seconds, requestRender);
      playing.add(image);
    }
    requestRender();
  };
  const setVolume = (volume: number) => {
    // Playing videos apply it on their next frame.
    for (const image of selected) {
      if (!(image instanceof BoardImage) || image.asset.kind !== "video") {
        continue;
      }
      image.volume = volume;
      image.muted = volume === 0;
    }
    requestRender();
  };
  const setLoop = (loop: boolean) => {
    // Playing videos apply it on their next frame.
    for (const image of selectedPlayable()) image.loop = loop;
    requestRender();
  };
  const setSpeed = (speed: number) => {
    for (const image of selectedPlayable()) image.speed = speed;
    requestRender();
  };
  return {
    playing,
    isPlayable,
    selectedPlayable,
    setPlaying,
    setMuted,
    stepFrame,
    seekFrame,
    seekTime,
    setVolume,
    setLoop,
    setSpeed,
  };
}

export type PlaybackCommands = ReturnType<typeof createPlayback>;
