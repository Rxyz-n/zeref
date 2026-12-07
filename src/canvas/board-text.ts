import { CanvasTextMetrics, Graphics, Text } from "pixi.js";

import { BoardItem } from "./board-item";
import { boundsOf, clipToConvex, type Point } from "./geometry";
import { grayscaleColor } from "./grayscale";
import {
  baselineShift,
  fontEpoch,
  layoutText,
  LINE_HEIGHT,
  TEXT_FONT_FAMILY,
  textFont,
  wrapText,
} from "./text-layout";

// How the frame sizes, as in Figma (see docs/IN-PROGRESS.md, "Viết text"):
// - auto-width: grows to fit the text; lines break only at newlines.
// - auto-height: fixed width, lines wrap, grows down to fit.
// - fixed: fixed width and height; text taller than the frame overflows.
export type TextResize = "auto-width" | "auto-height" | "fixed";
export type TextAlign = "left" | "center" | "right";
// Fixed frames only: the others are as tall as their text.
export type TextVerticalAlign = "top" | "middle" | "bottom";

// Longest text an item takes, in UTF-16 code units.
export const TEXT_MAX_LENGTH = 10_000;
// Letters and background of new text: zinc-100, and none.
export const TEXT_COLOR = "#f4f4f7";
// Background a text gets when turned on from none: zinc-700, under which
// the default letters still read.
export const TEXT_BACKGROUND = "#3e3e4a";
// Font sizes the text bar takes, in board px.
export const FONT_SIZE_MIN = 1;
export const FONT_SIZE_MAX = 10_000;

// Largest texture side the GPU takes; set once the renderer is ready.
let maxTextureSide = 4096;
export function setTextTextureLimit(side: number) {
  maxTextureSide = side;
}

// Ms the zoom stays put before text is drawn again at its resolution.
const REDRAW_DELAY = 150;
// Room around the letters in the texture, by font size, for marks drawn
// past the line (stacked Vietnamese diacritics).
const PADDING = 0.25;

// One text item: letters drawn with Pixi Text over an optional background
// (a sticky note). Transform only changes the frame, never the letters'
// size: `sx` and `sy` stay ±1, flips only. Anything that scales items sets
// them, and `settle` turns that into the frame.
export class BoardText extends BoardItem {
  readonly type = "text" as const;
  text: string;
  resize: TextResize = "auto-width";
  // Board px.
  fontSize: number;
  // "#rrggbb".
  color = TEXT_COLOR;
  // "#rrggbb", or null for none.
  background: string | null = null;
  align: TextAlign = "left";
  verticalAlign: TextVerticalAlign = "top";
  // Hides the letters while a textarea edits them.
  editing = false;

  private readonly fill = new Graphics();
  private readonly label: Text;
  // The groups' clips, masking the letters; the background is cut itself.
  private readonly mask = new Graphics();
  private destroyed = false;
  // Whether the fonts for the text have loaded: until then nothing shows.
  private fontsReady = false;
  // Inputs of the letters and of the shapes when last drawn.
  private drawn = "";
  private shaped = "";
  // Resolution the letters are drawn at, and the one the zoom wants, since
  // when.
  private resolution = 0;
  private wanted = 0;
  private wantedSince = 0;
  // Lines as last wrapped, with what they were wrapped from.
  private wrapped = { key: "", lines: [] as string[] };

  constructor(
    text: string,
    fontSize: number,
    name = "",
    id: string = crypto.randomUUID(),
  ) {
    super({ width: 1, height: fontSize * LINE_HEIGHT }, name, id);
    this.text = text;
    this.fontSize = fontSize;
    this.label = new Text({
      text: "",
      style: {
        // A copy: Pixi quotes the names in the array it is given.
        fontFamily: [...TEXT_FONT_FAMILY],
        whiteSpace: "pre",
      },
    });
    this.view.addChild(this.fill, this.label, this.mask);
    this.view.visible = false;
  }

  // New text with the same letters, style, transform, frame, corners,
  // black and white, opacity and group. Off the board, like a new one.
  clone() {
    const copy = new BoardText(this.text, this.fontSize, this.name);
    this.copyTo(copy);
    copy.resize = this.resize;
    copy.color = this.color;
    copy.background = this.background;
    copy.align = this.align;
    copy.verticalAlign = this.verticalAlign;
    return copy;
  }

  // Undoes the transform, corners, black and white and opacity, keeping its
  // center, letters, style and frame.
  reset() {
    this.sx = 1;
    this.sy = 1;
    this.rotation = 0;
    this.radii = [0, 0, 0, 0];
    this.grayscale = false;
    this.opacity = 1;
  }

  // Waits for the fonts of the text, which draws once they are in.
  async init() {
    try {
      await document.fonts.load(textFont(this.fontSize), this.text || " ");
    } catch {
      // Drawn with the fallback font.
    }
    if (this.destroyed) return;
    CanvasTextMetrics.clearMetrics();
    this.fontsReady = true;
    this.drawn = "";
  }

  get isLoading() {
    return !this.fontsReady || this.wanted !== this.resolution;
  }

  // Lines as drawn: wrapped at the frame's width but in auto-width.
  lines() {
    const maxWidth = this.resize === "auto-width" ? null : this.width;
    const key = [this.text, this.fontSize, maxWidth, fontEpoch()].join();
    if (key !== this.wrapped.key) {
      this.wrapped = {
        key,
        lines: wrapText(this.text, this.fontSize, maxWidth),
      };
    }
    return this.wrapped.lines;
  }

  // Fits an auto-width frame to the text, or an auto-height frame's height,
  // keeping its top, and the side its lines align to (auto-width only).
  // Fixed frames stay.
  fit() {
    if (this.resize === "fixed") return;
    const auto = this.resize === "auto-width";
    const block = layoutText(
      this.text,
      this.fontSize,
      auto ? null : this.width,
    );
    const width = auto ? Math.max(1, Math.ceil(block.width)) : this.width;
    const height = block.height;
    const dx = auto
      ? ((width - this.width) / 2) *
        (this.align === "left" ? 1 : this.align === "right" ? -1 : 0)
      : 0;
    const dy = (height - this.height) / 2;
    this.move(dx, dy);
    this.frame = {
      width: width / Math.abs(this.sx),
      height: height / Math.abs(this.sy),
    };
  }

  // Moves the frame's center by (dx, dy) board px along its own axes, as
  // drawn: a flip turns the axis around.
  private move(dx: number, dy: number) {
    const cos = Math.cos(this.rotation);
    const sin = Math.sin(this.rotation);
    const lx = dx * Math.sign(this.sx);
    const ly = dy * Math.sign(this.sy);
    this.x += lx * cos - ly * sin;
    this.y += lx * sin + ly * cos;
  }

  // As Figma does when a frame is resized: a changed height makes it
  // fixed; a changed width alone makes auto-width auto-height, which then
  // fits its height to the new width.
  override settle() {
    const width = this.width;
    const height = this.height;
    const changedWidth = Math.abs(width - this.frame.width) > 1e-6;
    const changedHeight = Math.abs(height - this.frame.height) > 1e-6;
    this.frame = { width, height };
    this.sx = Math.sign(this.sx) || 1;
    this.sy = Math.sign(this.sy) || 1;
    if (changedHeight) this.resize = "fixed";
    else if (changedWidth && this.resize === "auto-width") {
      this.resize = "auto-height";
    }
    if (changedWidth || changedHeight) this.fit();
  }

  // Height of the lines, in board px.
  blockHeight() {
    return this.lines().length * this.fontSize * LINE_HEIGHT;
  }

  // Top of the lines from the frame's center, in board px along the frame's
  // axes: a fixed frame places them by its vertical alignment, overflowing
  // the frame.
  blockTop() {
    const h = this.height;
    if (this.resize !== "fixed" || this.verticalAlign === "top") return -h / 2;
    const block = this.blockHeight();
    return this.verticalAlign === "middle" ? -block / 2 : h / 2 - block;
  }

  // Axis-aligned box around what is drawn, letters overflowing a fixed
  // frame included, in world coordinates. For culling: everything else
  // works with the frame.
  drawnBounds() {
    const hw = this.width / 2;
    const top = Math.min(this.blockTop(), -this.height / 2);
    const bottom = Math.max(
      this.blockTop() + this.blockHeight(),
      this.height / 2,
    );
    return boundsOf(
      [
        { x: -hw, y: top },
        { x: hw, y: top },
        { x: hw, y: bottom },
        { x: -hw, y: bottom },
      ].map((p) => this.toWorld(this.unscaled(p))),
    );
  }

  // Board px along the frame's axes to local units.
  private unscaled(p: Point): Point {
    return { x: p.x / Math.abs(this.sx), y: p.y / Math.abs(this.sy) };
  }

  // Draws the text for the view: `onScreen` false hides it. `worldScale`
  // gives the zoom, which the letters are drawn sharp for once it stays
  // put; `hold` keeps their resolution as it is (a camera move in
  // progress).
  update(
    onScreen: boolean,
    worldScale: { x: number; y: number },
    hold = false,
  ) {
    this.view.visible = onScreen && this.fontsReady;
    if (!this.view.visible) {
      // Drawn again for the zoom when back on screen.
      this.wanted = this.resolution;
      return;
    }
    const width = this.width;
    const height = this.height;
    const color = this.grayscale ? grayscaleColor(this.color) : this.color;
    const lines = this.lines();
    const text = lines.join("\n");
    const drawn = [text, this.fontSize, color, this.align, fontEpoch()].join();
    if (drawn !== this.drawn) {
      this.drawn = drawn;
      this.label.text = text;
      this.label.style.fontSize = this.fontSize;
      this.label.style.lineHeight = this.fontSize * LINE_HEIGHT;
      this.label.style.padding = Math.ceil(this.fontSize * PADDING);
      this.label.style.fill = color;
      this.label.style.align = this.align;
    }
    const lineWidth = CanvasTextMetrics.measureText(
      text,
      this.label.style,
    ).width;
    this.label.x =
      this.align === "left"
        ? -width / 2
        : this.align === "right"
          ? width / 2 - lineWidth
          : -lineWidth / 2;
    this.label.y = this.blockTop() + baselineShift(this.fontSize);
    this.label.visible = !this.editing;
    this.updateShapes(width, height);
    this.updateResolution(
      Math.abs(worldScale.y),
      Math.max(lineWidth, lines.length * this.fontSize * LINE_HEIGHT),
      hold,
    );
    this.view.position.set(this.x, this.y);
    this.view.rotation = this.rotation;
    this.view.scale.set(Math.sign(this.sx) || 1, Math.sign(this.sy) || 1);
    this.view.alpha = this.opacity * this.groupOpacity;
  }

  // Background and the groups' clips, in board px along the frame's axes.
  private updateShapes(width: number, height: number) {
    const background =
      this.background &&
      (this.grayscale ? grayscaleColor(this.background) : this.background);
    const shaped = [
      width,
      height,
      background,
      ...this.radii,
      ...this.groupClips.flatMap((c) => [
        c.left,
        c.top,
        c.right,
        c.bottom,
        c.radius,
      ]),
      ...(this.groupClips.length ? [this.x, this.y, this.rotation] : []),
    ].join();
    if (shaped === this.shaped) return;
    this.shaped = shaped;
    // Local units are board px here: `sx` and `sy` are ±1 when drawn.
    const clips = this.groupClips.map((clip) => this.localOutline(clip));
    this.fill.clear();
    if (background) {
      let polygon = this.roundedFrame();
      for (const clip of clips) polygon = clipToConvex(polygon, clip);
      if (polygon.length >= 3) {
        this.fill.poly(polygon.flatMap((p) => [p.x, p.y])).fill(background);
      }
    }
    this.mask.clear();
    if (!clips.length) {
      this.label.mask = null;
      return;
    }
    let polygon = clips[0];
    for (const clip of clips.slice(1)) polygon = clipToConvex(polygon, clip);
    if (polygon.length >= 3) {
      this.mask.poly(polygon.flatMap((p) => [p.x, p.y])).fill(0xffffff);
    }
    this.label.mask = this.mask;
  }

  // Draws the letters again for `zoom` once it stays put, at the screen's
  // resolution, in steps of √2, within the GPU's texture limit for `side`,
  // the block's longest side in board px.
  private updateResolution(zoom: number, side: number, hold: boolean) {
    const exact = window.devicePixelRatio * zoom;
    const stepped = 2 ** (Math.round(Math.log2(exact) * 2) / 2);
    const padded = side + 2 * Math.ceil(this.fontSize * PADDING);
    const wanted = Math.min(stepped, maxTextureSide / Math.max(1, padded));
    const now = performance.now();
    if (wanted !== this.wanted) {
      this.wanted = wanted;
      this.wantedSince = now;
    }
    if (wanted === this.resolution) return;
    if (this.resolution && (hold || now - this.wantedSince < REDRAW_DELAY)) {
      return;
    }
    this.resolution = wanted;
    this.label.resolution = wanted;
  }

  destroy() {
    this.destroyed = true;
    this.view.destroy({ children: true });
  }
}
