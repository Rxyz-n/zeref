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

// Characters a line may not start with (closing marks, small kana), or not
// end with (opening marks), as browsers' Japanese line breaking keeps them.
const NO_START = new Set(
  "、。，．・：；？！ー〜」』）】〉》〕｝］’”ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ,.:;?!)]}%",
);
const NO_END = new Set("「『（【〈《〔｛［‘“([{");
// Scripts written without spaces, which break between any two characters.
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}　-〿＀-￯]/u;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// Pieces of a paragraph a line may break after: a word with the spaces
// after it, or a CJK character, kept together with the marks that can't be
// split from it.
function breakUnits(paragraph: string) {
  const units: string[] = [];
  let unit = "";
  let glue = false;
  for (const { segment } of graphemes.segment(paragraph)) {
    const space = /^\s+$/.test(segment);
    const cjk = CJK.test(segment);
    const startsNew =
      unit !== "" &&
      !glue &&
      !NO_START.has(segment) &&
      !space &&
      (cjk || /\s$/.test(unit) || CJK.test(unit.at(-1)!));
    if (startsNew) {
      units.push(unit);
      unit = "";
    }
    unit += segment;
    glue = NO_END.has(segment);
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
  for (const paragraph of paragraphs) {
    let line = "";
    const fits = (s: string) => measure(s.trimEnd(), fontSize) <= maxWidth;
    for (const unit of breakUnits(paragraph)) {
      if (fits(line + unit)) {
        line += unit;
        continue;
      }
      if (line) lines.push(line.trimEnd());
      line = "";
      if (fits(unit)) {
        line = unit;
        continue;
      }
      // Too long for a line of its own: breaks between characters.
      for (const { segment } of graphemes.segment(unit)) {
        if (line && !fits(line + segment)) {
          lines.push(line.trimEnd());
          line = "";
        }
        line += segment;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

// Lines of `text` and the size of the block they make, in board px.
export function layoutText(
  text: string,
  fontSize: number,
  maxWidth: number | null,
) {
  const lines = wrapText(text, fontSize, maxWidth);
  return {
    lines,
    width: Math.max(0, ...lines.map((line) => measure(line, fontSize))),
    height: lines.length * fontSize * LINE_HEIGHT,
  };
}

// Shift down that puts Pixi's baseline where CSS puts it, in board px at
// `fontSize`: CSS centers the font's ascent and descent in the line, Pixi
// the ink of a few tall and deep letters (see CanvasTextMetrics).
const shifts = new Map<number, number>();
export function baselineShift(fontSize: number) {
  let shift = shifts.get(fontSize);
  if (shift === undefined) {
    context ??= newContext();
    context.font = textFont(fontSize);
    const font = context.measureText("Hg");
    const ink = context.measureText(
      CanvasTextMetrics.METRICS_STRING + CanvasTextMetrics.BASELINE_SYMBOL,
    );
    shift =
      (font.fontBoundingBoxAscent -
        font.fontBoundingBoxDescent -
        (ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent)) /
      2;
    shifts.set(fontSize, shift);
  }
  return shift;
}

// Counts the fonts that finished loading, which change how text measures,
// so text drawn before lays out again. Pixi caches each font's metrics too.
let fontLoads = 0;
export const fontEpoch = () => fontLoads;
document.fonts.addEventListener("loadingdone", () => {
  fontLoads++;
  // A context keeps the font it resolved when `font` was set.
  context = null;
  shifts.clear();
  CanvasTextMetrics.clearMetrics();
});
