import {
  Container,
  Graphics,
  ImageSource,
  Mesh,
  MeshGeometry,
  Sprite,
  Text,
  Texture,
  type TextureShader,
} from "pixi.js";
import { ImageOff } from "pulsoicon-core/icons/image-off";

import { loadPoster, savePoster } from "@/storage/assets";

import { AnimatedPlayer } from "./animated-player";
import {
  boundsOf,
  clipToConvex,
  clipToRect,
  CORNER_SEGMENTS,
  inRoundedRect,
  roundedOutline,
  type Point,
  type RoundedRect,
} from "./geometry";
import { createGrayscaleShader, setShaderTexture } from "./grayscale";
import {
  frameVariants,
  VARIANT_SIDE,
  VARIANTS,
  type ImageAsset,
  type Variant,
} from "./image-asset";
import { VideoPlayer } from "./video-player";

// "GIF" badge on animated images and "Video" on videos, in screen px:
// height, padding beside the text, corner radius, gap from the frame's
// corner, and the frame's shortest on-screen side that still shows it at
// full size. Smaller frames shrink it in proportion.
const BADGE_HEIGHT = 16;
const BADGE_PADDING_X = 4;
const BADGE_RADIUS = 4;
const BADGE_INSET = 6;
const BADGE_FULL_SIDE = 64;
// zinc-900 and zinc-50.
const BADGE_COLOR = 0x18181e;
const BADGE_TEXT_COLOR = 0xfafafc;
// Subheadline, as the app's other small labels.
const BADGE_FONT = '600 11px "Be Vietnam Pro"';

// Drawn over the frame in place of the image while its asset is missing
// from storage: zinc-800, with an "image off" icon in zinc-500 at
// the middle, PLACEHOLDER_ICON_SIZE screen px, shrunk on small frames like
// the badge. The icon's texture is PLACEHOLDER_ICON_TEXTURE px a side, for
// mipmaps to shrink.
const PLACEHOLDER_COLOR = 0x27272e;
const PLACEHOLDER_ICON_SIZE = 24;
const PLACEHOLDER_ICON_TEXTURE = 96;
// Drawn from an <img>, so it's built as SVG markup from the icon's shapes,
// with the attributes pulsoicon-react puts on its <svg>.
const PLACEHOLDER_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="${PLACEHOLDER_ICON_TEXTURE}" height="${PLACEHOLDER_ICON_TEXTURE}" viewBox="0 0 24 24" fill="none" stroke="#70717f" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ImageOff.nodes
  .map(
    ([tag, attrs]) =>
      `<${tag} ${Object.entries(attrs)
        .map(([name, value]) => `${name}="${value}"`)
        .join(" ")}/>`,
  )
  .join("")}</svg>`;

// The placeholder's icon, shared by every image; null until it has loaded.
let placeholderIcon: Texture | null = null;
let placeholderIconLoad: Promise<void> | null = null;
function loadPlaceholderIcon() {
  placeholderIconLoad ??= (async () => {
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(PLACEHOLDER_ICON)}`;
    await image.decode();
    placeholderIcon = new Texture({
      source: new ImageSource({ resource: image, autoGenerateMipmaps: true }),
    });
  })();
  return placeholderIconLoad;
}

// Triangle fans over n vertices, by n.
const fans = new Map<number, Uint32Array>();
function fanIndices(n: number) {
  let indices = fans.get(n);
  if (!indices) {
    indices = new Uint32Array(
      Array.from({ length: n - 2 }, (_, i) => [0, i + 1, i + 2]).flat(),
    );
    fans.set(n, indices);
  }
  return indices;
}

// Image inside its frame, in local units (see BoardImage).
export interface Content {
  // Center, from the frame's center.
  x: number;
  y: number;
  // Radians, clockwise.
  rotation: number;
  // Scale of the original size, per image axis. Negative mirrors.
  sx: number;
  sy: number;
}

export type Radii = [number, number, number, number];

// Kinds of board item, as named to the user. Videos are BoardImages with a
// video asset; text comes with TextItem. Animated images (GIF, animated
// WebP/APNG) are images, as in PureRef.
export type ItemType = "image" | "video" | "text";

// One image on the board. Swaps textures between variants (LOD) and frees
// the larger ones when they are not needed.
export class BoardImage {
  // From the board's saved data; new for new images and clones.
  readonly id: string;
  readonly type: ItemType;
  // What the board draws: `mesh`, or `grayscaleMesh` in its place while
  // black and white. Two meshes, not one with its shader swapped: Pixi
  // caches whether a mesh is batched, misses the swap and keeps drawing it
  // in the batch.
  readonly view = new Container();
  // Draws the part of the image inside the frame, as a polygon with UVs, so
  // a crop needs no mask.
  private readonly mesh: Mesh;
  private textures: Partial<Record<Variant, Texture>> = {};
  // Loads under way; the textures come from `blobs`.
  private loading = new Map<Variant, Promise<void>>();
  // The variant `update` last wanted; null off screen.
  private wanted: Variant | null = null;
  private destroyed = false;
  // Inputs of the mesh's polygon when it was last built.
  private shape = "";
  // Whether that polygon has any area.
  private covers = false;
  // Same polygon in black and white, with its shader. Made on first use;
  // the custom shader takes it out of the batch.
  private grayscaleMesh: Mesh | null = null;
  private grayscaleShader: TextureShader | null = null;
  // "GIF" (animated images) or "Video" (videos) in the frame's top-left
  // corner on screen; null on still images. Above the meshes, so images on
  // top hide it too. Empty until `init`.
  private badge: Container | null = null;
  // Whether `asset` only stands in for one loading, or missing from storage
  // (see `pending`): there is nothing to load or play.
  private pending = false;
  // Drawn in place of the meshes while pending (see PLACEHOLDER_COLOR):
  // the frame's fill and the icon. Shown while `missing`.
  private placeholder: {
    view: Container;
    fill: Graphics;
    icon: Sprite;
  } | null = null;
  // Play an animated image or a video, or hold the frame it paused on; at
  // most one is set, by the asset's kind. Null shows the still frame.
  private animatedPlayer: AnimatedPlayer | null = null;
  private videoPlayer: VideoPlayer | null = null;
  // The variants of the frame at `position`, made when playing stops; null
  // at the start, where the asset's are that frame.
  private poster: Record<Variant, Blob> | null = null;
  // A stopped player, still drawn until the variants of the frame it
  // stopped on have loaded, so the image doesn't flash another frame.
  private held: AnimatedPlayer | VideoPlayer | null = null;
  // See `stillPosition`.
  private still = 0;
  // Counts `showStill` calls, so only the last one swaps the variants.
  private stillRun = 0;
  // Whether `showStill` is reading the frame's variants from storage.
  private stillLoading = false;

  // Swapped only by `setAsset`, for a pending image's.
  asset: ImageAsset;

  // Transform of the frame, in world coordinates. Applied to the view in
  // `update`. Local units are original image px before this scale.
  // Center of the frame.
  x = 0;
  y = 0;
  // Scale, per axis (stretching makes them differ). Negative mirrors the
  // frame and the image in it along that axis.
  sx = 1;
  sy = 1;
  // Radians, clockwise.
  rotation = 0;
  // Frame size, in local units. Starts as the whole image; cropping changes
  // it. Parts of the frame the image doesn't reach show empty.
  frame: { width: number; height: number };
  // Placement of the image inside the frame.
  content: Content = { x: 0, y: 0, rotation: 0, sx: 1, sy: 1 };
  // Corner radius of the frame, in board px, so corners stay round when the
  // frame stretches. Per frame corner, clockwise from top-left. May exceed
  // what fits; see `cornerRadii`.
  radii: Radii = [0, 0, 0, 0];
  // Draws the whole image, ignoring the frame. Set while cropping.
  showWhole = false;
  // Draws the image in black and white, to check values.
  grayscale = false;
  // 0 to 1. Even at 0 the image is still hovered and selected by its frame.
  opacity = 1;
  // Pending only: whether the asset is missing from storage, so the frame
  // shows a placeholder; while loading it shows nothing.
  missing = false;
  // Opacity of the groups it is in that it applies itself, where no
  // container fades the group as a whole (see group-layers.ts).
  groupOpacity = 1;
  // Rounded boxes, in board px, the groups it is in cut it to (see clipOf
  // in groups.ts); set with `groupOpacity`.
  groupClips: RoundedRect[] = [];
  // Shown in the layers panel; empty shows the type instead.
  name: string;
  // Group it is in (see groups.ts); null at the board's root.
  parentId: string | null = null;
  // Animated images and videos only: whether playing goes on from the
  // first frame after the last, and how fast, 1 being the file's own timing. Playback
  // settings: undo, redo and `reset` leave them be.
  loop = true;
  speed = 1;
  // Videos only: whether the sound is off, and how loud it is when on, 0
  // to 1. Playback settings, as above.
  muted = true;
  volume = 1;
  // Animated images and videos: where playing stopped, as a frame index or
  // in seconds. Shown still, and playing goes on from there. As the
  // playback settings above.
  position = 0;

  constructor(asset: ImageAsset, name = "", id: string = crypto.randomUUID()) {
    this.id = id;
    this.asset = asset;
    this.type = asset.kind === "video" ? "video" : "image";
    this.name = name;
    this.frame = { width: asset.width, height: asset.height };
    this.mesh = new Mesh({
      geometry: new MeshGeometry({
        positions: new Float32Array(8),
        uvs: new Float32Array(8),
        indices: fanIndices(4),
      }),
      texture: Texture.EMPTY,
    });
    this.view.addChild(this.mesh);
    if (asset.kind !== "image") {
      this.badge = new Container();
      this.view.addChild(this.badge);
    }
    this.view.visible = false;
  }

  // An image whose asset, with `assetId`, is loading or missing from
  // storage: drawn as nothing, or a placeholder when `missing`, until
  // `setAsset`. It is an item like any other: it is hovered, selected,
  // moved, laid out and saved by its frame, which stands in for the asset's
  // size. It can't be cropped, reset or played.
  static pending(
    assetId: string,
    type: ItemType,
    frame: { width: number; height: number },
    name: string,
    id: string,
  ) {
    const image = new BoardImage(
      {
        id: assetId,
        kind: type === "video" ? "video" : "image",
        width: frame.width,
        height: frame.height,
        // Never read: a pending image loads nothing.
        blobs: {} as Record<Variant, Blob>,
      },
      name,
      id,
    );
    image.pending = true;
    return image;
  }

  // Whether the asset is loading or missing (see `pending`).
  get isPending() {
    return this.pending;
  }

  // Swaps the stand-in asset of a pending image for `asset`, once loaded,
  // and loads it as `init` does.
  async setAsset(asset: ImageAsset) {
    this.asset = asset;
    this.pending = false;
    this.missing = false;
    this.placeholder?.view.destroy({ children: true });
    this.placeholder = null;
    this.shape = "";
    // A pending image of type "image" may turn out animated.
    const badge = asset.kind !== "image" && !this.badge;
    if (badge) {
      this.badge = new Container();
      this.view.addChild(this.badge);
    }
    await Promise.all([this.loadStill(), badge && this.drawBadge()]);
  }

  // New image with the same asset, transform, crop, corners, black and
  // white, opacity, loop, speed, sound, volume, the frame it stopped on and
  // the group it is in. Starts with no textures and off the board, like a
  // new image.
  clone() {
    const copy = new BoardImage(this.asset, this.name);
    copy.parentId = this.parentId;
    copy.x = this.x;
    copy.y = this.y;
    copy.sx = this.sx;
    copy.sy = this.sy;
    copy.rotation = this.rotation;
    copy.frame = { ...this.frame };
    copy.content = { ...this.content };
    copy.radii = [...this.radii];
    copy.grayscale = this.grayscale;
    copy.opacity = this.opacity;
    copy.loop = this.loop;
    copy.speed = this.speed;
    copy.muted = this.muted;
    copy.volume = this.volume;
    copy.position = this.position;
    copy.poster = this.poster;
    copy.still = this.still;
    copy.pending = this.pending;
    copy.missing = this.missing;
    return copy;
  }

  // Undoes every change since the image was added, keeping its center:
  // original size, no rotation, flip, crop or corners, in color and opaque.
  // Does nothing while pending: the asset's size isn't known.
  reset() {
    if (this.pending) return;
    this.sx = 1;
    this.sy = 1;
    this.rotation = 0;
    this.frame = { width: this.asset.width, height: this.asset.height };
    this.content = { x: 0, y: 0, rotation: 0, sx: 1, sy: 1 };
    this.radii = [0, 0, 0, 0];
    this.grayscale = false;
    this.opacity = 1;
  }

  // Board size of the frame, positive even when flipped.
  get width() {
    return this.frame.width * Math.abs(this.sx);
  }
  get height() {
    return this.frame.height * Math.abs(this.sy);
  }

  // Local point to world.
  toWorld(p: Point): Point {
    const lx = p.x * this.sx;
    const ly = p.y * this.sy;
    const cos = Math.cos(this.rotation);
    const sin = Math.sin(this.rotation);
    return {
      x: this.x + lx * cos - ly * sin,
      y: this.y + lx * sin + ly * cos,
    };
  }

  // World point to local.
  toLocal(p: Point): Point {
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const cos = Math.cos(this.rotation);
    const sin = Math.sin(this.rotation);
    return {
      x: (dx * cos + dy * sin) / this.sx,
      y: (-dx * sin + dy * cos) / this.sy,
    };
  }

  // Frame corners in local units, clockwise from top-left.
  frameCorners(): Point[] {
    const hw = this.frame.width / 2;
    const hh = this.frame.height / 2;
    return [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];
  }

  // Corner radii as drawn, in board px, per frame corner. Where two on one
  // side don't fit, all shrink by the same factor, like CSS.
  cornerRadii(): Radii {
    const { width, height, radii } = this;
    const [a, b, c, d] = radii;
    const k = Math.min(
      1,
      width / (a + b),
      height / (b + c),
      width / (c + d),
      height / (d + a),
    );
    return radii.map((r) => r * k) as Radii;
  }

  // Frame outline in local units, clockwise from top-left, with the corners
  // rounded.
  private roundedFrame(): Point[] {
    const radii = this.cornerRadii();
    return this.frameCorners().flatMap((corner, i) => {
      const r = radii[i];
      if (!r) return [corner];
      // Round in board px, so elliptical in local units when stretched.
      const rx = r / Math.abs(this.sx);
      const ry = r / Math.abs(this.sy);
      const cx = corner.x - Math.sign(corner.x) * rx;
      const cy = corner.y - Math.sign(corner.y) * ry;
      // Corner 0 starts on the left side (π); each next one a quarter on.
      const start = Math.PI * (1 + i / 2);
      return Array.from({ length: CORNER_SEGMENTS + 1 }, (_, s) => {
        const a = start + ((s / CORNER_SEGMENTS) * Math.PI) / 2;
        return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
      });
    });
  }

  // Outline of `clip` (board px) in local units, clockwise from its
  // top-left, so elliptical where the image is stretched.
  private localOutline(clip: RoundedRect): Point[] {
    const points = roundedOutline(clip).map((p) => this.toLocal(p));
    // A flip turns it counterclockwise.
    return this.sx * this.sy < 0 ? points.reverse() : points;
  }

  // Whole image's corners in local units, clockwise from its top-left.
  contentCorners(): Point[] {
    return [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ].map(([u, v]) => this.contentPoint(u, v));
  }

  // Fraction (u, v) of the whole image to local units.
  contentPoint(u: number, v: number): Point {
    const { content } = this;
    const lx = (u - 0.5) * this.asset.width * content.sx;
    const ly = (v - 0.5) * this.asset.height * content.sy;
    const cos = Math.cos(content.rotation);
    const sin = Math.sin(content.rotation);
    return {
      x: content.x + lx * cos - ly * sin,
      y: content.y + lx * sin + ly * cos,
    };
  }

  // Local point to fraction (u, v) of the whole image.
  contentFraction(p: Point) {
    const { content } = this;
    const dx = p.x - content.x;
    const dy = p.y - content.y;
    const cos = Math.cos(content.rotation);
    const sin = Math.sin(content.rotation);
    return {
      u: (dx * cos + dy * sin) / (this.asset.width * content.sx) + 0.5,
      v: (-dx * sin + dy * cos) / (this.asset.height * content.sy) + 0.5,
    };
  }

  // Frame corners in world coordinates, clockwise from top-left.
  corners(): Point[] {
    return this.frameCorners().map((p) => this.toWorld(p));
  }

  // Frame outline in world coordinates, clockwise from top-left, with the
  // corners rounded.
  outline(): Point[] {
    return this.roundedFrame().map((p) => this.toWorld(p));
  }

  // Axis-aligned box around what is drawn, in world coordinates.
  bounds() {
    const local = this.showWhole ? this.contentCorners() : this.frameCorners();
    return boundsOf(local.map((p) => this.toWorld(p)));
  }

  // Whether the world point (x, y) is inside the frame, and not where its
  // groups cut it off (see `groupClips`).
  contains(x: number, y: number) {
    const p = this.toLocal({ x, y });
    return (
      Math.abs(p.x) <= this.frame.width / 2 &&
      Math.abs(p.y) <= this.frame.height / 2 &&
      this.groupClips.every((clip) => inRoundedRect(clip, { x, y }))
    );
  }

  // Whether a variant, or the placeholder's icon, is still loading; it
  // shows on the next render.
  get isLoading() {
    return (
      this.loading.size > 0 ||
      this.held !== null ||
      this.stillLoading ||
      (this.missing && this.pending && !placeholderIcon)
    );
  }

  // Where the still frame shown was stopped, once its variants are stored:
  // the position to save, which later visits can show.
  // Pending: the one saved, which `showStill` noted.
  get stillPosition() {
    return this.pending ? this.position : this.still;
  }

  // Variants of the still frame shown.
  get stillBlobs() {
    return this.poster ?? this.asset.blobs;
  }

  // Whether an animated image or a video is playing (not paused or still).
  get isPlaying() {
    return (
      this.animatedPlayer?.isPlaying ?? this.videoPlayer?.isPlaying ?? false
    );
  }

  // Frame of an animated image to show, from 0.
  get frameIndex() {
    return this.animatedPlayer?.frameIndex ?? this.position;
  }

  // Videos: seconds played.
  get time() {
    return this.videoPlayer?.currentTime ?? this.position;
  }

  // Videos: length in seconds, from the player once it knows, else from the
  // file as uploaded; null when neither knows (some recorded WebM).
  get duration() {
    const duration = this.videoPlayer?.duration ?? this.asset.duration;
    return duration !== undefined && Number.isFinite(duration)
      ? duration
      : null;
  }

  // Whether it plays or holds the frame it paused on.
  get hasPlayer() {
    return this.animatedPlayer !== null || this.videoPlayer !== null;
  }

  // Plays an animated image or a video from where it paused or stopped;
  // `onFrame` runs on each new frame. Does nothing on still images.
  play(onFrame: () => void) {
    if (this.asset.kind === "video") this.videoPlayerFor(onFrame)?.play();
    else this.playerFor(onFrame)?.play();
  }

  // Animated images: pauses and shows the frame `delta` frames on, wrapping
  // around. Videos: seeks `delta` × 5 seconds on, playing or not. `onFrame`
  // as in `play`. Does nothing on still images.
  step(delta: number, onFrame: () => void) {
    if (this.asset.kind === "video") this.videoPlayerFor(onFrame)?.skip(delta);
    else this.playerFor(onFrame)?.step(delta);
  }

  // Pauses an animated image and shows frame `index`; `onFrame` as in
  // `play`. Does nothing on still images.
  seek(index: number, onFrame: () => void) {
    this.playerFor(onFrame)?.seek(index);
  }

  // Videos: seeks to `seconds`, playing or not; `onFrame` as in `play`.
  seekTime(seconds: number, onFrame: () => void) {
    this.videoPlayerFor(onFrame)?.seekTime(seconds);
  }

  // The animated image's player, made on first use; null on other items.
  private playerFor(onFrame: () => void) {
    const { original, frameCount } = this.asset;
    if (!original || !frameCount || this.destroyed) return null;
    this.animatedPlayer ??= new AnimatedPlayer(
      original,
      frameCount,
      this.position,
      this,
      onFrame,
    );
    return this.animatedPlayer;
  }

  // The video's player, made on first use; null on other items.
  private videoPlayerFor(onFrame: () => void) {
    const { original, kind, duration } = this.asset;
    if (!original || kind !== "video" || this.destroyed) return null;
    this.videoPlayer ??= new VideoPlayer(
      original,
      duration,
      this.position,
      this,
      onFrame,
    );
    return this.videoPlayer;
  }

  // Holds the frame shown.
  pause() {
    this.animatedPlayer?.pause();
    this.videoPlayer?.pause();
  }

  // Ends playing and frees the decoder. The frame it stopped on becomes the
  // still one, drawn by the player until its variants have loaded.
  stop() {
    const player = this.animatedPlayer ?? this.videoPlayer;
    if (!player) return;
    this.animatedPlayer = null;
    this.videoPlayer = null;
    player.pause();
    // Nothing shown yet: the still frame stays.
    if (!player.texture) {
      player.destroy();
      return;
    }
    this.position =
      player instanceof VideoPlayer ? player.currentTime : player.frameIndex;
    if (this.held) this.drop(this.held);
    this.held = player;
    void this.holdUntilPoster(player);
  }

  // Swaps the still variants for those of the frame `player` stopped on,
  // stored first, then drops it.
  private async holdUntilPoster(player: AnimatedPlayer | VideoPlayer) {
    const { position } = this;
    try {
      let poster: Record<Variant, Blob> | null = null;
      if (position > 0) {
        const bitmap = await player.snapshot();
        try {
          // It fits a texture already: the player's.
          poster = await frameVariants(bitmap, VARIANT_SIDE.display);
        } finally {
          bitmap.close();
        }
        await savePoster(this.asset.id, position, poster);
      }
      // Stopped again since, or destroyed: that one takes over.
      if (this.held !== player || this.destroyed) return;
      // Ends a `showStill` still loading: this frame is newer.
      this.stillRun++;
      this.stillLoading = false;
      this.still = position;
      await this.swapPoster(poster);
    } catch {
      // Not copied: the old still frame comes back.
    } finally {
      this.drop(player);
    }
  }

  // Shows the stored still frame at `position`, as saved by an earlier
  // visit; the first frame when it isn't stored. Playing goes on
  // from there. Does nothing while a player is set. A pending image only
  // notes it, for `setAsset`.
  async showStill(position: number) {
    if (this.pending) {
      this.position = position;
      return;
    }
    if (this.hasPlayer || position === this.still) return;
    this.position = position;
    this.still = position;
    const run = ++this.stillRun;
    this.stillLoading = true;
    try {
      const poster =
        position > 0
          ? ((await loadPoster(this.asset.id, position)) ?? null)
          : null;
      if (run !== this.stillRun || this.destroyed) return;
      await this.swapPoster(poster);
    } finally {
      if (run === this.stillRun) this.stillLoading = false;
    }
  }

  // Swaps the still variants for `poster`'s, or the asset's with null.
  private async swapPoster(poster: Record<Variant, Blob> | null) {
    if (poster === this.poster) return;
    this.poster = poster;
    // Loads from the old variants finish first, then go.
    await Promise.all(this.loading.values());
    for (const variant of VARIANTS) this.release(variant);
    const wanted = new Set<Variant>(["micro", this.wanted ?? "micro"]);
    await Promise.all([...wanted].map((variant) => this.load(variant)));
  }

  // Destroys a stopped player, undrawn first.
  private drop(player: AnimatedPlayer | VideoPlayer) {
    if (this.held === player) this.held = null;
    if (player.texture && this.mesh.texture === player.texture) {
      this.setTexture(Texture.EMPTY);
    }
    player.destroy();
  }

  // Loads `micro`, which stays resident so there is always something to
  // draw: of the still frame at `position` when there is one stored.
  async init() {
    await Promise.all([this.loadStill(), this.badge && this.drawBadge()]);
  }

  private loadStill() {
    return this.position > 0 && !this.poster
      ? this.showStill(this.position)
      : this.load("micro");
  }

  // Draws the badge to fit its text, once the font has loaded: Pixi draws
  // text with whatever font is there at the time.
  private async drawBadge() {
    await document.fonts.load(BADGE_FONT);
    if (this.destroyed) return;
    const text = new Text({
      text: this.asset.kind === "video" ? "Video" : "GIF",
      anchor: 0.5,
      style: {
        fontFamily: ["Be Vietnam Pro", "sans-serif"],
        fontSize: 11,
        fontWeight: "600",
        fill: BADGE_TEXT_COLOR,
      },
    });
    const width = Math.ceil(text.width) + 2 * BADGE_PADDING_X;
    text.position.set(width / 2, BADGE_HEIGHT / 2);
    this.badge!.addChild(
      new Graphics()
        .roundRect(0, 0, width, BADGE_HEIGHT, BADGE_RADIUS)
        .fill({ color: BADGE_COLOR, alpha: 0.9 }),
      text,
    );
  }

  // `wanted` is the variant for the current zoom, or null when off screen.
  // `hold` keeps the textures as they are, drawing the best one loaded.
  // `worldScale` places the badge; without it the badge stays where it is.
  update(
    wanted: Variant | null,
    hold = false,
    worldScale?: { x: number; y: number },
  ) {
    this.wanted = wanted;
    // Off screen or off the board: back to the still frame.
    if (wanted === null) this.stop();
    if (this.badge) {
      this.badge.visible = !this.isPlaying;
      if (worldScale) this.placeBadge(worldScale);
    }
    const covers = this.updateShape();
    if (this.pending) {
      const shown = this.missing && covers;
      if (shown && worldScale) this.placeIcon(worldScale);
      this.placeholder!.view.visible = shown;
      this.view.visible = wanted !== null && shown;
      this.placeView();
      return;
    }
    // Off screen: drop everything but `micro`.
    const target = wanted ?? "micro";

    if (!hold && !this.textures[target]) void this.load(target);

    if (this.grayscale && !this.grayscaleMesh) {
      this.grayscaleShader = createGrayscaleShader();
      this.grayscaleMesh = new Mesh({
        geometry: this.mesh.geometry,
        shader: this.grayscaleShader,
      });
      // Under the badge.
      this.view.addChildAt(this.grayscaleMesh, 1);
    }
    this.mesh.visible = !this.grayscale;
    if (this.grayscaleMesh) this.grayscaleMesh.visible = this.grayscale;
    // Keep showing the current texture until the target is ready. UVs are
    // fractions of the image, so they fit every variant and the player's.
    const texture =
      this.animatedPlayer?.texture ??
      this.videoPlayer?.texture ??
      this.held?.texture ??
      this.textures[target] ??
      this.best();
    if (texture) this.setTexture(texture);
    this.view.visible = wanted !== null && covers && texture !== undefined;
    this.placeView();

    if (!hold && this.textures[target]) {
      for (const variant of VARIANTS) {
        if (variant !== "micro" && variant !== target) this.release(variant);
      }
    }
  }

  private placeView() {
    this.view.position.set(this.x, this.y);
    this.view.rotation = this.rotation;
    this.view.scale.set(this.sx, this.sy);
    this.view.alpha = this.opacity * this.groupOpacity;
  }

  destroy() {
    this.destroyed = true;
    for (const player of [this.animatedPlayer, this.videoPlayer, this.held]) {
      if (player) this.drop(player);
    }
    this.animatedPlayer = null;
    this.videoPlayer = null;
    for (const variant of VARIANTS) this.release(variant);
    this.view.destroy({ children: true });
    // Meshes don't destroy their shader.
    this.grayscaleShader?.destroy();
  }

  // Keeps the badge the same size and upright on screen, inside the frame's
  // corner that is top-left on screen; shrinks it on small images.
  private placeBadge(worldScale: { x: number; y: number }) {
    const badge = this.badge!;
    // Local units to screen px, per axis; negative where flipped.
    const kx = worldScale.x * this.sx;
    const ky = worldScale.y * this.sy;
    const size = Math.min(
      1,
      (this.frame.width * Math.abs(kx)) / BADGE_FULL_SIDE,
      (this.frame.height * Math.abs(ky)) / BADGE_FULL_SIDE,
    );
    // That corner's index (clockwise from top-left), to clear its rounding:
    // the arc is r(1 - 1/√2) in from the corner along the diagonal.
    const corner = kx > 0 ? (ky > 0 ? 0 : 3) : ky > 0 ? 1 : 2;
    const radius = this.cornerRadii()[corner] * Math.abs(worldScale.y);
    // Where the badge's top-left corner goes.
    const offset = BADGE_INSET * size + radius * (1 - Math.SQRT1_2);
    badge.scale.set(size / kx, size / ky);
    badge.position.set(
      -Math.sign(kx) * (this.frame.width / 2) + offset / kx,
      -Math.sign(ky) * (this.frame.height / 2) + offset / ky,
    );
  }

  // Keeps the placeholder's icon the same size on screen, at the middle of
  // the frame, as `placeBadge` the badge.
  private placeIcon(worldScale: { x: number; y: number }) {
    const { icon } = this.placeholder!;
    if (placeholderIcon) icon.texture = placeholderIcon;
    else void loadPlaceholderIcon();
    const kx = worldScale.x * this.sx;
    const ky = worldScale.y * this.sy;
    const size = Math.min(
      1,
      (this.frame.width * Math.abs(kx)) / BADGE_FULL_SIDE,
      (this.frame.height * Math.abs(ky)) / BADGE_FULL_SIDE,
    );
    const scale = (PLACEHOLDER_ICON_SIZE * size) / PLACEHOLDER_ICON_TEXTURE;
    icon.scale.set(scale / kx, scale / ky);
  }

  private setTexture(texture: Texture) {
    this.mesh.texture = texture;
    if (this.grayscaleMesh && this.grayscaleShader) {
      this.grayscaleMesh.texture = texture;
      setShaderTexture(this.grayscaleShader, texture);
    }
  }

  // Rebuilds the mesh's polygon (local units) and UVs when the frame, the
  // content, the corners or the group clips changed. Returns whether any of the image is
  // drawn.
  private updateShape() {
    const { frame, content } = this;
    const rounded = !this.showWhole && this.radii.some((r) => r > 0);
    const shape = [
      frame.width,
      frame.height,
      content.x,
      content.y,
      content.rotation,
      content.sx,
      content.sy,
      this.showWhole,
      // Rounded corners depend on the scale too: radii are in board px.
      ...(rounded ? [...this.radii, this.sx, this.sy] : []),
      // The group clips are in board px: they depend on the whole pose.
      ...this.groupClips.flatMap((c) => [
        c.left,
        c.top,
        c.right,
        c.bottom,
        c.radius,
      ]),
      ...(this.groupClips.length
        ? [this.x, this.y, this.rotation, this.sx, this.sy]
        : []),
    ].join();
    const { geometry } = this.mesh;
    if (shape === this.shape) return this.covers;
    this.shape = shape;

    // Pending: the frame, as the asset's size isn't known.
    const whole = this.pending ? this.frameCorners() : this.contentCorners();
    const hw = frame.width / 2;
    const hh = frame.height / 2;
    let polygon = this.showWhole
      ? whole
      : rounded
        ? clipToConvex(whole, this.roundedFrame())
        : clipToRect(whole, { left: -hw, top: -hh, right: hw, bottom: hh });
    for (const clip of this.groupClips) {
      polygon = clipToConvex(polygon, this.localOutline(clip));
    }
    if (this.pending) {
      this.fillPlaceholder(polygon);
    } else if (polygon.length >= 3) {
      const n = polygon.length;
      // Resized to fit the polygon, so no empty triangles are drawn.
      if (geometry.positions.length !== n * 2) {
        geometry.positions = new Float32Array(n * 2);
        geometry.uvs = new Float32Array(n * 2);
        geometry.indices = fanIndices(n);
      }
      const { positions, uvs } = geometry;
      polygon.forEach((p, i) => {
        const { u, v } = this.contentFraction(p);
        positions[i * 2] = p.x;
        positions[i * 2 + 1] = p.y;
        uvs[i * 2] = u;
        uvs[i * 2 + 1] = v;
      });
      geometry.getBuffer("aPosition").update();
      geometry.getBuffer("aUV").update();
    }
    this.covers = polygon.length >= 3;
    return this.covers;
  }

  // Fills the placeholder over `polygon`, in local units; made on first use,
  // under the badge.
  private fillPlaceholder(polygon: Point[]) {
    if (!this.placeholder) {
      const fill = new Graphics();
      const icon = new Sprite(Texture.EMPTY);
      icon.anchor.set(0.5);
      const view = new Container();
      view.addChild(fill, icon);
      this.view.addChildAt(view, 0);
      this.placeholder = { view, fill, icon };
    }
    const { fill } = this.placeholder;
    fill.clear();
    if (polygon.length >= 3) {
      fill.poly(polygon.flatMap((p) => [p.x, p.y])).fill(PLACEHOLDER_COLOR);
    }
  }

  private best() {
    for (const variant of [...VARIANTS].reverse()) {
      if (this.textures[variant]) return this.textures[variant];
    }
  }

  // Loads `variant` of the still frame, or joins its load under way. None
  // while pending.
  private load(variant: Variant) {
    if (this.pending) return Promise.resolve();
    let load = this.loading.get(variant);
    if (!load) {
      load = this.loadNow(variant).finally(() => this.loading.delete(variant));
      this.loading.set(variant, load);
    }
    return load;
  }

  private async loadNow(variant: Variant) {
    const blobs = this.poster ?? this.asset.blobs;
    const bitmap = await createImageBitmap(blobs[variant]);
    // Destroyed, or now showing another frame: `update` asks again.
    if (this.destroyed || blobs !== (this.poster ?? this.asset.blobs)) {
      bitmap.close();
      return;
    }
    this.textures[variant] = new Texture({
      // Mipmaps keep the texture smooth when drawn smaller than its size.
      source: new ImageSource({
        resource: bitmap,
        autoGenerateMipmaps: true,
      }),
    });
  }

  private release(variant: Variant) {
    const texture = this.textures[variant];
    if (!texture) return;
    delete this.textures[variant];
    if (this.mesh.texture === texture) this.setTexture(Texture.EMPTY);
    const bitmap = texture.source.resource as ImageBitmap;
    texture.destroy(true);
    bitmap.close();
  }
}
