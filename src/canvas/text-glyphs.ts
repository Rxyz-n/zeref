import {
  create,
  registerFormat,
  type Font,
  type Glyph,
  type PathCommand,
} from "fontkit/core";
import { WOFF2Font } from "fontkit/formats/WOFF2Font";
import { CanvasSource, GraphicsContext, Polygon, Texture } from "pixi.js";

import { grayOf } from "./grayscale";
import {
  BOLD_WEIGHT,
  linesWidth,
  REGULAR_WEIGHT,
  TEXT_FONT_FAMILY,
  textFont,
  type FontStyle,
} from "./text-layout";

// Letters of text items as shapes, so they stay sharp at any zoom: read
// from the font files the page's CSS loads, picked per character as the
// CSS picks them, and laid out with kerning and marks by fontkit. Each
// glyph is cut into triangles once and shared by every letter drawn with
// it. Emoji, and characters none of the files have, are pictures instead,
// drawn once by the browser with the fonts it finds for them.

registerFormat(WOFF2Font);

// How far upright letters lean for italic in a family without italic
// files, as browsers slant them: x per unit of height.
const OBLIQUE = 0.25;

// A font file at the weight it draws in, shared by the styles using it.
interface FontFile {
  url: string;
  weight: number;
  // Null until loaded, and when the file failed to (no glyphs then).
  font: Font | null;
  loading: Promise<void> | null;
  loaded: boolean;
}
const files = new Map<string, FontFile>();

interface Face {
  file: FontFile;
  // Code points the file covers, as first and last.
  ranges: [number, number][];
  // Slanted by `OBLIQUE`: upright letters drawn for italic.
  oblique: boolean;
  // Glyph shapes by id, in font units, y down; null for none (a space).
  shapes: Map<number, GraphicsContext | null>;
}

// For each style, the `@font-face` rules of the text's families in its
// weight and slant, in the order the CSS tries them. Italic takes a
// family's upright rules, slanted, when it has no italic ones. Read once
// the page's CSS has some.
const facesByStyle = new Map<string, Face[]>();
function allFaces(fontStyle: FontStyle) {
  const key = `${fontStyle.bold} ${fontStyle.italic}`;
  const cached = facesByStyle.get(key);
  if (cached) return cached;
  const weight = fontStyle.bold ? BOLD_WEIGHT : REGULAR_WEIGHT;
  const byFamily = new Map<string, { italic: boolean; face: Face }[]>();
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      // Another origin's.
      continue;
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const { style } = rule;
      const family = style
        .getPropertyValue("font-family")
        .replace(/^["']|["']$/g, "");
      const [min, max = min] = style
        .getPropertyValue("font-weight")
        .split(/\s+/)
        .map(Number);
      const url = /url\(["']?([^"')]+)["']?\)\s*format\(["']?woff2/.exec(
        style.getPropertyValue("src"),
      )?.[1];
      const slant = style.getPropertyValue("font-style") || "normal";
      if (
        !url ||
        (slant !== "normal" && slant !== "italic") ||
        !(min <= weight && weight <= max)
      ) {
        continue;
      }
      const href = new URL(url, sheet.href ?? document.baseURI).href;
      const fileKey = `${weight} ${href}`;
      let file = files.get(fileKey);
      if (!file) {
        file = { url: href, weight, font: null, loading: null, loaded: false };
        files.set(fileKey, file);
      }
      const list = byFamily.get(family) ?? [];
      byFamily.set(family, list);
      list.push({
        italic: slant === "italic",
        face: {
          file,
          ranges: parseRanges(style.getPropertyValue("unicode-range")),
          oblique: false,
          shapes: new Map(),
        },
      });
    }
  }
  const found = TEXT_FONT_FAMILY.flatMap((family) => {
    const list = byFamily.get(family) ?? [];
    const italics = list.filter((entry) => entry.italic);
    if (!fontStyle.italic) {
      return list.filter((entry) => !entry.italic).map(({ face }) => face);
    }
    if (italics.length) return italics.map(({ face }) => face);
    return list.map(({ face }) => ({ ...face, oblique: true }));
  });
  if (found.length) facesByStyle.set(key, found);
  return found;
}

// `U+0102-0103, U+4??` as code point ranges; all of them when empty.
function parseRanges(value: string): [number, number][] {
  if (!value.trim()) return [[0, 0x10ffff]];
  return value.split(",").map((part) => {
    const [first, last = first] = part.trim().replace(/^u\+/i, "").split("-");
    return [
      parseInt(first.replace(/\?/g, "0"), 16),
      parseInt(last.replace(/\?/g, "f"), 16),
    ];
  });
}

// Counts the files that finished loading, after which text lays out again.
let faceLoads = 0;
export const glyphEpoch = () => faceLoads;

function load(file: FontFile) {
  file.loading ??= fetch(file.url)
    .then((response) => {
      if (!response.ok) throw new Error(`${response.status} ${file.url}`);
      return response.arrayBuffer();
    })
    .then((buffer) => {
      let font = create(new Uint8Array(buffer));
      // Variable fonts don't start at the weight the CSS asks for.
      if (font.variationAxes.wght) {
        font = font.getVariation({ wght: file.weight });
      }
      file.font = font;
    })
    .catch(() => {
      // Drawn without it.
    })
    .finally(() => {
      file.loaded = true;
      faceLoads++;
    });
  return file.loading;
}

// Face that draws `codePoint` in `style`: the first covering it that has
// its glyph. Undefined while one it may come from loads, null for none.
function faceFor(codePoint: number, style: FontStyle): Face | null | undefined {
  for (const face of allFaces(style)) {
    if (!face.ranges.some(([a, b]) => a <= codePoint && codePoint <= b)) {
      continue;
    }
    if (!face.file.loaded) {
      void load(face.file);
      return undefined;
    }
    if (face.file.font?.hasGlyphForCodePoint(codePoint)) return face;
  }
  return null;
}

// Whether the faces for `text` in `style` have loaded; starts loading
// those that haven't.
export function glyphsReady(text: string, style: FontStyle) {
  let ready = true;
  for (const char of new Set(text)) {
    if (faceFor(char.codePointAt(0)!, style) === undefined) ready = false;
  }
  return ready;
}

// Resolves once the faces for `text` in `style` have loaded.
export async function loadGlyphs(text: string, style: FontStyle) {
  while (!glyphsReady(text, style)) {
    await Promise.all(
      allFaces(style)
        .filter((face) => !face.file.loaded && face.file.loading)
        .map((face) => face.file.loading),
    );
  }
}

// Where an underline goes at `fontSize` in `style`, in board px: from the
// baseline down to its top, and how thick. From the first font, as CSS
// takes it, once loaded; usual values until then.
export function underlineOf(fontSize: number, style: FontStyle) {
  const font = faceFor("a".codePointAt(0)!, style)?.file.font;
  if (!font?.underlineThickness) {
    return { offset: fontSize * 0.1, thickness: fontSize * 0.06 };
  }
  const scale = fontSize / font.unitsPerEm;
  const thickness = font.underlineThickness * scale;
  // Fonts give the line's center, y up.
  return { offset: -font.underlinePosition * scale - thickness / 2, thickness };
}

export type PlacedGlyph = {
  // Board px from the line's start on its baseline: to the shape's origin,
  // or to the picture's top left.
  x: number;
  y: number;
  // Board px per font unit, or per picture px.
  scale: number;
} & (
  | { kind: "shape"; shape: GraphicsContext }
  // In `texture`, which is `picture`'s own or its black and white one.
  | { kind: "picture"; picture: Picture; texture: Texture }
);

const MARK = /\p{M}/u;
// Clusters drawn as emoji: by default, or asked for (U+FE0F), keycaps and
// flags.
const EMOJI = /\p{Emoji_Presentation}|\uFE0F|\u20E3|\p{Regional_Indicator}/u;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// Glyphs of `line` at `fontSize` in `style`, with pictures in black and
// white when `gray`, and its width in board px. Characters whose faces haven't loaded
// (see `glyphsReady`) show as pictures. Each picture glyph holds its
// picture: release it with `releasePicture` once it is no longer drawn.
export function shapeLine(
  line: string,
  fontSize: number,
  style: FontStyle,
  gray: boolean,
) {
  const glyphs: PlacedGlyph[] = [];
  let x = 0;
  let run = "";
  // Not narrowed to null: `flush` and the loop below set it.
  let runFace = null as Face | null;
  const flush = () => {
    const font = runFace?.file.font;
    if (run && font) {
      const scale = fontSize / font.unitsPerEm;
      const laid = font.layout(run);
      laid.glyphs.forEach((glyph, i) => {
        const at = laid.positions[i];
        const shape = shapeOf(runFace!, glyph);
        if (shape) {
          glyphs.push({
            kind: "shape",
            shape,
            x: x + at.xOffset * scale,
            y: -at.yOffset * scale,
            scale,
          });
        }
        x += at.xAdvance * scale;
      });
    }
    run = "";
    runFace = null;
  };
  for (const { segment } of graphemes.segment(line.normalize("NFC"))) {
    const chars = [...segment];
    if (
      EMOJI.test(segment) ||
      chars.some((char) => !faceFor(char.codePointAt(0)!, style))
    ) {
      flush();
      const picture = holdPicture(segment, style);
      if (picture) {
        const scale = fontSize / picture.size;
        glyphs.push({
          kind: "picture",
          picture,
          texture:
            gray && picture.colored
              ? (picture.grayTexture ??= grayTextureOf(picture.texture))
              : picture.texture,
          x: x - picture.left * scale,
          y: -picture.top * scale,
          scale,
        });
      }
      // As the browser lays it out, so lines break as in the textarea.
      x += linesWidth([segment], fontSize, style);
      continue;
    }
    for (const char of chars) {
      const codePoint = char.codePointAt(0)!;
      // Marks stay with the letter they sit on when its face has them.
      const face: Face | null =
        MARK.test(char) && runFace?.file.font?.hasGlyphForCodePoint(codePoint)
          ? runFace
          : faceFor(codePoint, style)!;
      if (face !== runFace) {
        flush();
        runFace = face;
      }
      run += char;
    }
  }
  flush();
  return { glyphs, width: x };
}

// Font sizes pictures are drawn at: they show sharp up to about this size
// on screen, and soften past it. Characters no face has are drawn smaller
// than emoji: there can be thousands of them (a page of Korean), each a
// picture.
const TEXT_PICTURE_SIZE = 64;
const EMOJI_PICTURE_SIZE = 128;

export interface Picture {
  grapheme: string;
  // Its key in `pictures`.
  key: string;
  // Font size it is drawn at.
  size: number;
  // Px from the top left to the pen on the baseline.
  left: number;
  top: number;
  // Whether it has colors of its own (an emoji), which the text's color
  // doesn't tint.
  colored: boolean;
  texture: Texture;
  // In black and white, made when first asked for.
  grayTexture: Texture | null;
  // Glyphs holding it.
  users: number;
}

// Pictures by style and cluster; null for one that draws nothing.
const pictures = new Map<string, Picture | null>();
// Pictures no glyph holds, least recently released first: kept, up to
// `UNUSED_MAX`, so text typed again doesn't draw them again.
const unused = new Set<Picture>();
const UNUSED_MAX = 200;

function holdPicture(grapheme: string, style: FontStyle) {
  const key = `${style.bold} ${style.italic} ${grapheme}`;
  let picture = pictures.get(key);
  if (picture === undefined) {
    picture = drawPicture(grapheme, key, style);
    pictures.set(key, picture);
  }
  if (!picture) return null;
  picture.users++;
  unused.delete(picture);
  return picture;
}

// Lets go of a picture `shapeLine` held, freeing pictures nothing holds
// past the few kept.
export function releasePicture(picture: Picture) {
  if (--picture.users > 0) return;
  unused.add(picture);
  if (unused.size <= UNUSED_MAX) return;
  const [oldest] = unused;
  unused.delete(oldest);
  pictures.delete(oldest.key);
  oldest.texture.destroy(true);
  oldest.grayTexture?.destroy(true);
}

// Draws `grapheme` in `style` in white, so text without colors of its own
// takes the text's color as a tint.
function drawPicture(
  grapheme: string,
  key: string,
  style: FontStyle,
): Picture | null {
  let drawn = draw(grapheme, TEXT_PICTURE_SIZE, style);
  if (drawn?.colored) drawn = draw(grapheme, EMOJI_PICTURE_SIZE, style);
  if (!drawn) return null;
  const { canvas, ...rest } = drawn;
  return {
    grapheme,
    key,
    ...rest,
    texture: textureOf(canvas),
    grayTexture: null,
    users: 0,
  };
}

function draw(grapheme: string, size: number, style: FontStyle) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  const font = textFont(size, style);
  context.font = font;
  const ink = context.measureText(grapheme);
  // A px of room on each side for the edges' antialiasing.
  const left = Math.ceil(ink.actualBoundingBoxLeft) + 1;
  const top = Math.ceil(ink.actualBoundingBoxAscent) + 1;
  const width = left + Math.ceil(ink.actualBoundingBoxRight) + 1;
  const height = top + Math.ceil(ink.actualBoundingBoxDescent) + 1;
  if (width <= 2 || height <= 2) return null;
  canvas.width = width;
  canvas.height = height;
  // Sizing the canvas resets its context.
  context.font = font;
  context.fillStyle = "#fff";
  context.fillText(grapheme, left, top);
  const { data } = context.getImageData(0, 0, width, height);
  let colored = false;
  for (let i = 0; i < data.length && !colored; i += 4) {
    colored = data[i] !== data[i + 1] || data[i] !== data[i + 2];
  }
  return { canvas, size, left, top, colored };
}

// `texture`'s picture in black and white, as the shader turns images.
function grayTextureOf(texture: Texture) {
  const canvas = texture.source.resource as HTMLCanvasElement;
  const { width, height } = canvas;
  const image = canvas.getContext("2d")!.getImageData(0, 0, width, height);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const gray = Math.round(grayOf(data[i], data[i + 1], data[i + 2]) * 255);
    data[i] = data[i + 1] = data[i + 2] = gray;
  }
  const copy = document.createElement("canvas");
  copy.width = width;
  copy.height = height;
  copy.getContext("2d")!.putImageData(image, 0, 0);
  return textureOf(copy);
}

// Mipmapped: pictures are mostly drawn smaller than they are.
const textureOf = (canvas: HTMLCanvasElement) =>
  new Texture({
    source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true }),
  });

function shapeOf(face: Face, glyph: Glyph) {
  let shape = face.shapes.get(glyph.id);
  if (shape === undefined) {
    shape = buildShape(
      glyph.path.commands,
      face.file.font!.unitsPerEm,
      face.oblique,
    );
    face.shapes.set(glyph.id, shape);
  }
  return shape;
}

// A glyph's outline as a shape in font units, y down: its curves cut into
// lines short enough to look round when zoomed far in, and the contours
// turning against the outer ones (as fonts mark holes) cut out of the
// smallest outer one around them. Slanted by `OBLIQUE` when `oblique`. Null
// for an empty outline.
function buildShape(
  commands: PathCommand[],
  unitsPerEm: number,
  oblique: boolean,
) {
  const contours = flatten(commands, unitsPerEm / 128);
  if (!contours.length) return null;
  if (oblique) {
    for (const points of contours) {
      for (let i = 0; i < points.length; i += 2) {
        points[i] -= points[i + 1] * OBLIQUE;
      }
    }
  }
  const areas = contours.map(signedArea);
  const largest = areas.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
  const outers: { points: number[]; area: number; holes: number[][] }[] = [];
  const holes: number[][] = [];
  contours.forEach((points, i) => {
    if (Math.sign(areas[i]) === Math.sign(largest)) {
      outers.push({ points, area: Math.abs(areas[i]), holes: [] });
    } else holes.push(points);
  });
  for (const hole of holes) {
    let parent: (typeof outers)[number] | null = null;
    for (const outer of outers) {
      if (
        (!parent || outer.area < parent.area) &&
        new Polygon(outer.points).contains(hole[0], hole[1])
      ) {
        parent = outer;
      }
    }
    parent?.holes.push(hole);
  }
  const shape = new GraphicsContext();
  for (const outer of outers) {
    shape.poly(outer.points).fill(0xffffff);
    if (!outer.holes.length) continue;
    for (const hole of outer.holes) shape.poly(hole);
    shape.cut();
  }
  return shape;
}

// Closed contours of a path as flat x, y lists, y flipped down, curves cut
// into lines about `step` long.
function flatten(commands: PathCommand[], step: number) {
  const contours: number[][] = [];
  let points: number[] = [];
  let x = 0;
  let y = 0;
  const end = () => {
    const n = points.length;
    if (n >= 4 && points[0] === points[n - 2] && points[1] === points[n - 1]) {
      points.length -= 2;
    }
    if (points.length >= 6 && signedArea(points) !== 0) contours.push(points);
    points = [];
  };
  const curve = (at: (t: number) => [number, number], length: number) => {
    const n = Math.min(64, Math.max(1, Math.ceil(length / step)));
    for (let i = 1; i <= n; i++) {
      const [px, py] = at(i / n);
      points.push(px, -py);
    }
  };
  for (const { command, args: a } of commands) {
    const x0 = x;
    const y0 = y;
    switch (command) {
      case "moveTo":
        end();
        points.push(a[0], -a[1]);
        break;
      case "lineTo":
        points.push(a[0], -a[1]);
        break;
      case "quadraticCurveTo":
        curve(
          (t) => {
            const u = 1 - t;
            return [
              u * u * x0 + 2 * u * t * a[0] + t * t * a[2],
              u * u * y0 + 2 * u * t * a[1] + t * t * a[3],
            ];
          },
          Math.hypot(a[0] - x0, a[1] - y0) +
            Math.hypot(a[2] - a[0], a[3] - a[1]),
        );
        break;
      case "bezierCurveTo":
        curve(
          (t) => {
            const u = 1 - t;
            return [
              u * u * u * x0 +
                3 * u * u * t * a[0] +
                3 * u * t * t * a[2] +
                t * t * t * a[4],
              u * u * u * y0 +
                3 * u * u * t * a[1] +
                3 * u * t * t * a[3] +
                t * t * t * a[5],
            ];
          },
          Math.hypot(a[0] - x0, a[1] - y0) +
            Math.hypot(a[2] - a[0], a[3] - a[1]) +
            Math.hypot(a[4] - a[2], a[5] - a[3]),
        );
        break;
      case "closePath":
        end();
        break;
    }
    if (a.length) {
      x = a[a.length - 2];
      y = a[a.length - 1];
    }
  }
  end();
  return contours;
}

// Area inside the points, by the shoelace formula: positive when they turn
// clockwise, y down.
function signedArea(points: number[]) {
  let sum = 0;
  const n = points.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    sum += points[i] * points[j + 1] - points[j] * points[i + 1];
  }
  return sum / 2;
}
