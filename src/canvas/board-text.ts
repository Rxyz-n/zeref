import { Container, Graphics, Sprite } from "pixi.js";

import { BoardItem } from "./board-item";
import { boundsOf, clipToConvex, type Point } from "./geometry";
import { grayscaleColor } from "./grayscale";
import {
  glyphEpoch,
  glyphsReady,
  loadGlyphs,
  releasePicture,
  shapeLine,
  underlineOf,
  type Picture,
} from "./text-glyphs";
import {
  baseline,
  fontEpoch,
  LINE_HEIGHT,
  linesWidth,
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

// One text item: letters drawn as shapes, emoji as pictures (see
// text-glyphs), over an optional background (a sticky note). Transform only changes the frame, never the letters'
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
  // "#rrggbb" the background takes when turned on, kept while it is off.
  backgroundColor = TEXT_BACKGROUND;
  align: TextAlign = "left";
  verticalAlign: TextVerticalAlign = "top";
  bold = false;
  italic = false;
  underline = false;
  // Hides the letters while a textarea edits them.
  editing = false;

  private readonly fill = new Graphics();
  private readonly letters = new Container();
  // The groups' clips, masking the letters; the background is cut itself.
  private readonly mask = new Graphics();
  private destroyed = false;
  // Whether the fonts for the text have loaded: until then nothing shows.
  private fontsReady = false;
  // Inputs of the letters and of the shapes when last drawn.
  private drawn = "";
  private shaped = "";
  // Whether new letters wait for font files; the old ones show until then.
  private glyphsPending = false;
  // Width of each line drawn, in board px.
  private lineWidths: number[] = [];
  // Pictures the letters hold, one per glyph drawing one.
  private pictures: Picture[] = [];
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
    this.view.addChild(this.fill, this.letters, this.mask);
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
    copy.backgroundColor = this.backgroundColor;
    copy.align = this.align;
    copy.verticalAlign = this.verticalAlign;
    copy.bold = this.bold;
    copy.italic = this.italic;
    copy.underline = this.underline;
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
      await document.fonts.load(
        textFont(this.fontSize, this),
        this.text || " ",
      );
    } catch {
      // Laid out with the fallback font.
    }
    await loadGlyphs(this.text, this);
    if (this.destroyed) return;
    this.fontsReady = true;
    this.drawn = "";
  }

  get isLoading() {
    return !this.fontsReady || this.glyphsPending;
  }

  // Lines as drawn: wrapped at the frame's width but in auto-width.
  lines() {
    const maxWidth = this.resize === "auto-width" ? null : this.width;
    const key = [
      this.text,
      this.fontSize,
      this.bold,
      this.italic,
      maxWidth,
      fontEpoch(),
    ].join();
    if (key !== this.wrapped.key) {
      this.wrapped = {
        key,
        lines: wrapText(this.text, this.fontSize, this, maxWidth),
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
    const width = auto
      ? Math.max(1, Math.ceil(linesWidth(this.lines(), this.fontSize, this)))
      : this.width;
    const height = this.blockHeight();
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

  // Draws the text for the view: `onScreen` false hides it.
  update(onScreen: boolean) {
    this.view.visible = onScreen && this.fontsReady;
    if (!this.view.visible) {
      // Not waited for off screen.
      this.glyphsPending = false;
      return;
    }
    const width = this.width;
    const height = this.height;
    const lines = this.lines();
    const color = this.grayscale ? grayscaleColor(this.color) : this.color;
    const drawn = [
      lines.join("\n"),
      this.fontSize,
      this.bold,
      this.italic,
      this.underline,
      color,
      this.grayscale,
      fontEpoch(),
      glyphEpoch(),
    ].join();
    if (drawn !== this.drawn) {
      this.glyphsPending = !glyphsReady(this.text, this);
      if (!this.glyphsPending) {
        this.drawn = drawn;
        this.drawLetters(lines, color);
      }
    }
    const top = this.blockTop() + baseline(this.fontSize, this);
    const lineHeight = this.fontSize * LINE_HEIGHT;
    this.letters.children.forEach((line, i) => {
      const lineWidth = this.lineWidths[i];
      line.position.set(
        this.align === "left"
          ? -width / 2
          : this.align === "right"
            ? width / 2 - lineWidth
            : -lineWidth / 2,
        top + i * lineHeight,
      );
    });
    this.letters.visible = !this.editing;
    this.updateShapes(width, height);
    this.view.position.set(this.x, this.y);
    this.view.rotation = this.rotation;
    this.view.scale.set(Math.sign(this.sx) || 1, Math.sign(this.sy) || 1);
    this.view.alpha = this.opacity * this.groupOpacity;
  }

  // Lays `lines` out in `color`: one container of glyphs for each, starting
  // on its baseline, underlined across its width if asked.
  private drawLetters(lines: string[], color: string) {
    for (const line of this.letters.removeChildren()) {
      line.destroy({ children: true });
    }
    // Released once the new letters hold theirs, so pictures both use
    // aren't freed in between.
    const released = this.pictures;
    this.pictures = [];
    const underline = this.underline && underlineOf(this.fontSize, this);
    this.lineWidths = lines.map((text) => {
      const { glyphs, width } = shapeLine(
        text,
        this.fontSize,
        this,
        this.grayscale,
      );
      const line = new Container();
      if (underline && width > 0) {
        const bar = new Graphics()
          .rect(0, underline.offset, width, underline.thickness)
          .fill(0xffffff);
        bar.tint = color;
        line.addChild(bar);
      }
      for (const glyph of glyphs) {
        const letter =
          glyph.kind === "shape"
            ? new Graphics(glyph.shape)
            : new Sprite(glyph.texture);
        letter.position.set(glyph.x, glyph.y);
        letter.scale.set(glyph.scale);
        if (glyph.kind === "picture") this.pictures.push(glyph.picture);
        if (glyph.kind === "shape" || !glyph.picture.colored) {
          letter.tint = color;
        }
        line.addChild(letter);
      }
      this.letters.addChild(line);
      return width;
    });
    released.forEach(releasePicture);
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
      this.letters.mask = null;
      return;
    }
    let polygon = clips[0];
    for (const clip of clips.slice(1)) polygon = clipToConvex(polygon, clip);
    if (polygon.length >= 3) {
      this.mask.poly(polygon.flatMap((p) => [p.x, p.y])).fill(0xffffff);
    }
    this.letters.mask = this.mask;
  }

  destroy() {
    this.destroyed = true;
    this.view.destroy({ children: true });
    this.pictures.forEach(releasePicture);
    this.pictures = [];
  }
}
