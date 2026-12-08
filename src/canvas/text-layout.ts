import { CanvasTextMetrics } from "pixi.js";

// How text items lay out their letters: font, line height, and where lines
// break. Shared by the Pixi text, the textarea that edits it, the frame's
// size and the board's thumbnail, so all of them break lines alike.

// The app's font, as `font-sans`: Be Vietnam Pro for Latin and Vietnamese,
// Noto Sans JP for Japanese and Cyrillic.
export const TEXT_FONT_FAMILY: readonly string[] = [
  "Be Vietnam Pro",
  "Noto Sans JP Variable",
  "sans-serif",
];
// Line height, by font size. Roomy: Vietnamese stacks diacritics.
export const LINE_HEIGHT = 1.4;

// CSS font of the text at `fontSize` px.
export function textFont(fontSize: number) {
  const families = TEXT_FONT_FAMILY.map((family) =>
    family === "sans-serif" ? family : `"${family}"`,
  );
  return `${fontSize}px ${families.join(", ")}`;
}

// Measures text; made again once fonts load (see below).
let context: OffscreenCanvasRenderingContext2D | null = null;
const newContext = () => new OffscreenCanvas(1, 1).getContext("2d")!;
// Width of `text` in board px at `fontSize`.
function measure(text: string, fontSize: number) {
  context ??= newContext();
  const font = textFont(fontSize);
  if (context.font !== font) context.font = font;
  return context.measureText(text).width;
}

// Widths of short pieces of text, by font size: lines are made of the same
// words and characters again and again.
const pieceWidths = new Map<number, Map<string, number>>();
// Longer pieces are measured each time, not kept.
const PIECE_MAX_LENGTH = 32;
function pieceWidth(piece: string, fontSize: number) {
  if (piece.length > PIECE_MAX_LENGTH) return measure(piece, fontSize);
  let widths = pieceWidths.get(fontSize);
  if (!widths) pieceWidths.set(fontSize, (widths = new Map()));
  let width = widths.get(piece);
  if (width === undefined) {
    if (widths.size >= 10_000) widths.clear();
    width = measure(piece, fontSize);
    widths.set(piece, width);
  }
  return width;
}

// Whether a line `width` px wide fits in `maxWidth`, as browsers lay it out:
// both cut to 1/64 px.
const within = (width: number, maxWidth: number) =>
  Math.floor(width * 64) <= Math.floor(maxWidth * 64);

// Characters a line may not start with (closing marks, small kana, `/`), or
// not end with (opening marks), as browsers' line breaking keeps them
// with `line-break: strict`, which the textarea editing the text uses.
const NO_START = new Set(
  "、。，．・：；？！ー〜」』）】〉》〕｝］’”ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ,.:;?!)]}%/",
);
const NO_END = new Set("「『（【〈《〔｛［‘“([{");
// Hyphens and dashes: a line may break after one, not before it unless
// after a space (`well-known`, `2026-12-08`).
const HYPHENS = new Set("-‐–");
// Marks a line may break after, inside a word: hyphens, `?` and `!`
// (`path?query`).
const BREAK_AFTER = new Set([...HYPHENS, "?", "!"]);
// Scripts written without spaces, and emoji, which break between any two
// characters.
const CJK =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}　-〿＀-￯\p{Emoji_Presentation}]/u;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// Pieces of a paragraph a line may break after: a word with the spaces
// after it, a part of a word up to a hyphen, `?` or `!`, or a CJK character
// or emoji, kept together with the marks that can't be split from it.
function breakUnits(paragraph: string) {
  const units: string[] = [];
  let unit = "";
  let last = "";
  for (const { segment } of graphemes.segment(paragraph)) {
    const space = /^\s+$/.test(segment);
    const afterSpace = /\s$/.test(last);
    const startsNew =
      unit !== "" &&
      !NO_END.has(last) &&
      !NO_START.has(segment) &&
      !space &&
      !(HYPHENS.has(segment) && !afterSpace) &&
      (afterSpace ||
        CJK.test(segment) ||
        CJK.test(last) ||
        BREAK_AFTER.has(last));
    if (startsNew) {
      units.push(unit);
      unit = "";
    }
    unit += segment;
    last = segment;
  }
  if (unit) units.push(unit);
  return units;
}

// Lines of `text` at `fontSize`, broken at its newlines and, with
// `maxWidth`, where a line would grow wider than it: as CSS
// `white-space: pre-wrap` with `overflow-wrap: anywhere`, spaces at the end
// of a wrapped line hang and a word too long for a line breaks inside.
export function wrapText(
  text: string,
  fontSize: number,
  maxWidth: number | null,
) {
  const paragraphs = text.split("\n");
  if (maxWidth === null) return paragraphs;
  const lines: string[] = [];
  // A line is narrower than the sum of its pieces' widths by its kerning
  // across them, often by most of a letter when a long word breaks between
  // characters, but wider by less than this.
  const slack = fontSize / 4;
  for (const paragraph of paragraphs) {
    let line = "";
    // The sum of the widths of the line's pieces.
    let width = 0;
    // Whether `piece` fits after the line, spaces at its end hanging. Told
    // by the sum of widths well inside the edge, measured otherwise.
    const fits = (piece: string) => {
      const sum = width + pieceWidth(piece.trimEnd(), fontSize);
      if (sum < maxWidth - slack) return true;
      return within(measure((line + piece).trimEnd(), fontSize), maxWidth);
    };
    const add = (piece: string) => {
      line += piece;
      width += pieceWidth(piece, fontSize);
    };
    const breakLine = () => {
      lines.push(line.trimEnd());
      line = "";
      width = 0;
    };
    for (const unit of breakUnits(paragraph)) {
      if (fits(unit)) {
        add(unit);
        continue;
      }
      if (line) breakLine();
      if (fits(unit)) {
        add(unit);
        continue;
      }
      // Too long for a line of its own: breaks between characters.
      for (const { segment } of graphemes.segment(unit)) {
        if (line && !fits(segment)) breakLine();
        add(segment);
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

// Width of the widest of `lines` at `fontSize`, in board px.
export function linesWidth(lines: string[], fontSize: number) {
  return Math.max(0, ...lines.map((line) => measure(line, fontSize)));
}

// Distance from a line's top to its baseline, in board px at `fontSize`,
// where CSS puts it: the font's ascent and descent centered in the line.
const baselines = new Map<number, number>();
export function baseline(fontSize: number) {
  let offset = baselines.get(fontSize);
  if (offset === undefined) {
    context ??= newContext();
    context.font = textFont(fontSize);
    const font = context.measureText("Hg");
    offset =
      (fontSize * LINE_HEIGHT +
        font.fontBoundingBoxAscent -
        font.fontBoundingBoxDescent) /
      2;
    baselines.set(fontSize, offset);
  }
  return offset;
}

// Counts the fonts that finished loading, which change how text measures,
// so text drawn before lays out again. Pixi caches each font's metrics too.
let fontLoads = 0;
export const fontEpoch = () => fontLoads;
function fontsChanged() {
  fontLoads++;
  // A context keeps the font it resolved when `font` was set.
  context = null;
  pieceWidths.clear();
  baselines.clear();
  CanvasTextMetrics.clearMetrics();
}
document.fonts.addEventListener("loadingdone", fontsChanged);

// Whether the font files `text` needs have loaded: the browser loads each
// part of a font (Vietnamese, Cyrillic, Japanese…) once a page uses it, and
// measures with a fallback font until then.
export const fontsLoaded = (fontSize: number, text: string) =>
  document.fonts.check(textFont(fontSize), text);

// Loads the font files `text` needs; resolves once it measures with them.
export async function loadFonts(fontSize: number, text: string) {
  if (fontsLoaded(fontSize, text)) return;
  try {
    await document.fonts.load(textFont(fontSize), text);
  } catch {
    // Measured with the fallback font.
    return;
  }
  // The set's `loadingdone` may come after this resolves.
  fontsChanged();
}
