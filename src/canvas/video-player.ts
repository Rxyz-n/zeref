import { ImageSource, Texture } from "pixi.js";

// How far `skip` goes, in seconds, as YouTube's arrow keys.
const SKIP_SECONDS = 5;

interface VideoSettings {
  readonly loop: boolean;
  readonly speed: number;
  muted: boolean;
  readonly volume: number;
}

// Plays a video into a texture through a <video> kept out of the DOM. Not
// Pixi's VideoSource: it updates on Ticker.shared, and the board only
// renders when asked to. A video larger than the GPU's texture limit goes
// through a canvas scaled down to it, drawn on every frame.
export class VideoPlayer {
  // The frame shown; null until the video has one.
  texture: Texture | null = null;
  private readonly video = document.createElement("video");
  // The scaled-down copy uploaded instead of `video`; null when it fits.
  private canvas: HTMLCanvasElement | null = null;
  private readonly url: string;
  // Length as found on upload, in seconds; for while the video doesn't know.
  private readonly knownDuration: number | undefined;
  // Seconds it starts at, until it has loaded there.
  private readonly startTime: number;
  // Read on play and on every frame, so changes apply while playing.
  // `muted` is set back when the browser won't play with sound.
  private readonly settings: VideoSettings;
  private readonly onFrame: () => void;
  private readonly listeners = new AbortController();
  // Pending requestVideoFrameCallback, or requestAnimationFrame where the
  // browser has none; 0 when none is.
  private frameRequest = 0;
  private playing = false;
  // Time the last seek asked for, until the video has shown it; and the
  // one the video is seeking to.
  private wanted: number | null = null;
  private seekingTo: number | null = null;

  // `onFrame` runs when `texture` shows a new frame, and when playing stops
  // on its own. `duration`: the length found on upload. `start`: the time of
  // the frame the board shows still, to go on from. `maxSide`: the GPU's
  // texture limit.
  constructor(
    source: Blob,
    duration: number | undefined,
    start: number,
    maxSide: number,
    settings: VideoSettings,
    onFrame: () => void,
  ) {
    this.knownDuration = duration;
    this.startTime = start;
    this.settings = settings;
    this.onFrame = onFrame;
    this.url = URL.createObjectURL(source);
    const { video } = this;
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const { signal } = this.listeners;
    video.addEventListener(
      "loadeddata",
      () => {
        const { videoWidth, videoHeight } = video;
        const scale = maxSide / Math.max(videoWidth, videoHeight);
        if (scale < 1) {
          this.canvas = document.createElement("canvas");
          this.canvas.width = Math.max(1, Math.floor(videoWidth * scale));
          this.canvas.height = Math.max(1, Math.floor(videoHeight * scale));
          this.drawFrame();
        }
        this.texture = new Texture({
          // Mipmaps keep the texture smooth when drawn smaller than its size.
          source: new ImageSource({
            resource: this.canvas ?? video,
            autoGenerateMipmaps: true,
          }),
        });
        this.watchFrames();
        this.onFrame();
        this.nextSeek();
      },
      { signal },
    );
    // Without loop: holds the last frame; playing again starts over.
    video.addEventListener("ended", () => this.stopped(), { signal });
    // Undecodable after all: holds the frame shown.
    video.addEventListener("error", () => this.stopped(), { signal });
    video.addEventListener(
      "seeked",
      () => {
        if (this.seekingTo === this.wanted) this.wanted = null;
        this.seekingTo = null;
        // requestVideoFrameCallback shows the frame; without it, show it here.
        if (!("requestVideoFrameCallback" in video)) this.showFrame();
        this.nextSeek();
      },
      { signal },
    );
    // A media fragment: loads the frame there first, not the first one.
    video.src = start ? `${this.url}#t=${start}` : this.url;
  }

  get isPlaying() {
    return this.playing;
  }

  // Seconds played; where a pending seek goes, so the time follows a held
  // key at once.
  get currentTime() {
    return (
      this.wanted ?? (this.texture ? this.video.currentTime : this.startTime)
    );
  }

  // Seconds; the length found on upload while the video doesn't know (NaN
  // before loading, Infinity in some recorded WebM until the browser has
  // read to the end). Null when neither knows.
  get duration() {
    for (const duration of [this.video.duration, this.knownDuration]) {
      if (duration !== undefined && Number.isFinite(duration)) return duration;
    }
    return null;
  }

  play() {
    if (this.playing) return;
    this.playing = true;
    this.applySettings();
    void this.start();
    this.watchFrames();
  }

  // Holds the frame shown.
  pause() {
    this.playing = false;
    this.video.pause();
  }

  // Seeks `delta` × SKIP_SECONDS on, staying within the video; playing or
  // paused, it stays so. Pressed again before the seek lands, it goes on
  // from where that one is going.
  skip(delta: number) {
    this.seekTime(this.currentTime + delta * SKIP_SECONDS);
  }

  // Seeks to `seconds`, staying within the video; playing or paused, it
  // stays so. Called again before the seek lands, only the last one counts.
  seekTime(seconds: number) {
    this.wanted = Math.min(this.duration ?? Infinity, Math.max(0, seconds));
    this.nextSeek();
  }

  // A copy of the frame in `texture`, at its size; only once there is one.
  snapshot() {
    return createImageBitmap(this.canvas ?? this.video);
  }

  destroy() {
    this.pause();
    this.cancelFrame();
    this.listeners.abort();
    // Lets the browser free the decoder now rather than on garbage collection.
    this.video.removeAttribute("src");
    this.video.load();
    URL.revokeObjectURL(this.url);
    this.texture?.destroy(true);
  }

  private async start(): Promise<void> {
    try {
      await this.video.play();
    } catch (error) {
      // Paused or destroyed before it started.
      if (!this.playing) return;
      // Sound needs a user gesture (autoplay policy): play muted instead.
      if (
        error instanceof DOMException &&
        error.name === "NotAllowedError" &&
        !this.video.muted
      ) {
        this.settings.muted = true;
        this.applySettings();
        return this.start();
      }
      this.stopped();
    }
  }

  // Seeks to `wanted`, once the video has a texture to show it in (frames
  // are watched from then on) and is done with the seek before: a held key
  // or a drag doesn't queue up seeks.
  private nextSeek() {
    if (this.wanted === null || this.seekingTo !== null || !this.texture) {
      return;
    }
    this.seekingTo = this.wanted;
    this.video.currentTime = this.wanted;
  }

  private stopped() {
    this.playing = false;
    // Shows the "Video" badge again.
    this.onFrame();
  }

  private applySettings() {
    this.video.loop = this.settings.loop;
    this.video.playbackRate = this.settings.speed;
    this.video.muted = this.settings.muted;
    this.video.volume = this.settings.volume;
  }

  // Uploads each new frame and renders it. requestVideoFrameCallback only
  // fires on new frames, seeks included, so it stays armed while paused at
  // no cost; the requestAnimationFrame fallback runs only while playing.
  private watchFrames() {
    if (this.frameRequest || !this.texture) return;
    const { video } = this;
    if ("requestVideoFrameCallback" in video) {
      this.frameRequest = video.requestVideoFrameCallback(() => {
        this.frameRequest = 0;
        this.showFrame();
        this.watchFrames();
      });
    } else if (this.playing) {
      this.frameRequest = requestAnimationFrame(() => {
        this.frameRequest = 0;
        this.showFrame();
        this.watchFrames();
      });
    }
  }

  // Uploads the video's current frame.
  private showFrame() {
    if (!this.texture) return;
    this.drawFrame();
    this.texture.source.update();
    if (this.playing) this.applySettings();
    this.onFrame();
  }

  // Copies the video's current frame into `canvas`, when there is one.
  private drawFrame() {
    const { canvas } = this;
    if (!canvas) return;
    canvas
      .getContext("2d")!
      .drawImage(this.video, 0, 0, canvas.width, canvas.height);
  }

  private cancelFrame() {
    if (!this.frameRequest) return;
    if ("requestVideoFrameCallback" in this.video) {
      this.video.cancelVideoFrameCallback(this.frameRequest);
    } else {
      cancelAnimationFrame(this.frameRequest);
    }
    this.frameRequest = 0;
  }
}
