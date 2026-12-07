import { ImageSource, Texture } from "pixi.js";

// Frames this short or without a duration play at 10 fps, as in browsers.
const MIN_FRAME_MS = 10;
const DEFAULT_FRAME_MS = 100;

// Plays an animated image (GIF, animated WebP or APNG) into a texture with
// ImageDecoder, each frame for its own duration over the speed. Without loop
// it stops on the last frame. Decodes one frame at a time, so memory stays at
// one frame whatever the length.
export class AnimatedPlayer {
  // The frame shown; null until the first one is decoded.
  texture: Texture | null = null;
  private readonly decoder: ImageDecoder;
  private readonly count: number;
  // Read on every frame, so changes apply while playing.
  private readonly settings: { readonly loop: boolean; readonly speed: number };
  private readonly onFrame: () => void;
  // Frame in `texture`, kept open until the next one replaces it.
  private frame: VideoFrame | null = null;
  // Duration of the frame in `texture`, at 1×.
  private frameMs = 0;
  // Frame to show: the one shown, or the one `seek` asked for last. Starts
  // on `start`, which the board shows still until the player has one.
  private index: number;
  // Frame in `texture`, or the still frame.
  private shown: number;
  // Run of the seek decoding frames, while one does.
  private seekRun: number | null = null;
  // When the next frame is due, in `performance.now()` ms.
  private due = 0;
  // Bumped to end the running loop, on pause and destroy.
  private run = 0;
  private playing = false;

  // `onFrame` runs when `texture` shows a new frame, and when playing stops
  // on its own. `start`: the frame the board shows still, to go on from.
  constructor(
    source: Blob,
    frameCount: number,
    start: number,
    settings: { readonly loop: boolean; readonly speed: number },
    onFrame: () => void,
  ) {
    this.index = start;
    this.shown = start;
    this.decoder = new ImageDecoder({
      data: source.stream(),
      type: source.type,
    });
    this.count = frameCount;
    this.settings = settings;
    this.onFrame = onFrame;
  }

  get isPlaying() {
    return this.playing;
  }

  // Frame to show, from 0: the one shown, or the one `seek` asked for last.
  get frameIndex() {
    return this.index;
  }

  play() {
    if (this.playing) return;
    this.playing = true;
    // The frame shown on pause gets its full duration again. The still
    // frame has none: the next follows at once.
    this.due = performance.now() + this.frameMs / this.settings.speed;
    void this.loop(++this.run);
  }

  // Holds the frame shown.
  pause() {
    this.playing = false;
    this.run++;
  }

  // Pauses and shows frame `index`. One frame decodes at a time, then the
  // last one asked for meanwhile, so scrubbing and a held key don't fall
  // behind.
  seek(index: number) {
    if (this.playing) this.pause();
    this.index = index;
    if (this.seekRun !== this.run) void this.seekLoop(this.run);
  }

  // Pauses and shows the frame `delta` frames on, wrapping around.
  step(delta: number) {
    this.seek((((this.index + delta) % this.count) + this.count) % this.count);
  }

  // A copy of the frame in `texture`; only once there is one.
  snapshot() {
    return createImageBitmap(this.frame!);
  }

  destroy() {
    this.pause();
    this.decoder.close();
    // Pixi doesn't close the frame it uploads.
    this.texture?.destroy(true);
    this.frame?.close();
  }

  private async loop(run: number) {
    try {
      while (this.run === run) {
        const index = (this.index + 1) % this.count;
        const { image } = await this.decoder.decode({ frameIndex: index });
        const wait = this.due - performance.now();
        if (wait > 0 && this.run === run) {
          await new Promise((resolve) => setTimeout(resolve, wait));
        }
        if (this.run !== run) {
          image.close();
          return;
        }
        this.index = index;
        this.show(image, index);
        if (index === this.count - 1 && !this.settings.loop) {
          // Ends the loop; playing again starts from the first frame.
          this.pause();
        } else {
          // Too late by more than a frame (a stall, a hidden tab): go on
          // from now instead of racing through the missed frames.
          const ms = this.frameMs / this.settings.speed;
          const now = performance.now();
          this.due = (now - this.due > ms ? now : this.due) + ms;
        }
        // Also shows the ▶ badge again when it ended.
        this.onFrame();
      }
    } catch {
      // Closed while decoding, or a broken frame: hold the frame shown.
      if (this.run === run) {
        this.playing = false;
        // Shows the ▶ badge again.
        this.onFrame();
      }
    }
  }

  private async seekLoop(run: number) {
    this.seekRun = run;
    try {
      while (this.run === run && this.shown !== this.index) {
        const index = this.index;
        const { image } = await this.decoder.decode({ frameIndex: index });
        // Played, or destroyed, since.
        if (this.run !== run) {
          image.close();
          return;
        }
        this.show(image, index);
        this.onFrame();
      }
    } catch {
      // Closed while decoding, or a broken frame: hold the frame shown.
    } finally {
      if (this.seekRun === run) this.seekRun = null;
    }
  }

  // Puts frame `index`, decoded as `image`, in `texture` and takes its
  // duration.
  private show(image: VideoFrame, index: number) {
    this.shown = index;
    const ms = (image.duration ?? 0) / 1000;
    this.frameMs = ms > MIN_FRAME_MS ? ms : DEFAULT_FRAME_MS;
    if (this.texture) {
      this.texture.source.resource = image;
      this.texture.source.update();
    } else {
      this.texture = new Texture({
        // Mipmaps keep the texture smooth when drawn smaller than its size.
        source: new ImageSource({ resource: image, autoGenerateMipmaps: true }),
      });
    }
    this.frame?.close();
    this.frame = image;
  }
}
