// What the app uses of fontkit, which ships no types.

declare module "fontkit/core" {
  export interface PathCommand {
    command:
      "moveTo" | "lineTo" | "quadraticCurveTo" | "bezierCurveTo" | "closePath";
    args: number[];
  }
  export interface Glyph {
    id: number;
    // Font units, y up.
    path: { commands: PathCommand[] };
  }
  export interface GlyphPosition {
    xAdvance: number;
    yAdvance: number;
    xOffset: number;
    yOffset: number;
  }
  export interface Font {
    unitsPerEm: number;
    // Font units, y up: the underline's center, and its thickness.
    underlinePosition: number;
    underlineThickness: number;
    variationAxes: Record<
      string,
      { name: string; min: number; default: number; max: number }
    >;
    hasGlyphForCodePoint(codePoint: number): boolean;
    layout(text: string): { glyphs: Glyph[]; positions: GlyphPosition[] };
    getVariation(settings: Record<string, number>): Font;
  }
  export function create(buffer: Uint8Array): Font;
  export function registerFormat(format: unknown): void;
}

declare module "fontkit/formats/WOFF2Font" {
  export const WOFF2Font: unknown;
}
