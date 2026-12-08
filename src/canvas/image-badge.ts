import {
  Container,
  Graphics,
  ImageSource,
  Sprite,
  Text,
  Texture,
} from "pixi.js";
import { ImageOff } from "pulsoicon-core/icons/image-off";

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
export const PLACEHOLDER_COLOR = 0x27272e;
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

// Whether the placeholder's icon has loaded.
export function placeholderIconLoaded() {
  return placeholderIcon !== null;
}

// Loads the badge's font: Pixi draws text with whatever font is there at
// the time.
export async function loadBadgeFont() {
  await document.fonts.load(BADGE_FONT);
}

// The badge's background and its `label`, to add to the badge's container,
// sized to fit the label. Call once the font has loaded.
export function badgeParts(label: string): [Graphics, Text] {
  const text = new Text({
    text: label,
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
  return [
    new Graphics()
      .roundRect(0, 0, width, BADGE_HEIGHT, BADGE_RADIUS)
      .fill({ color: BADGE_COLOR, alpha: 0.9 }),
    text,
  ];
}

// How much the badge and the placeholder's icon shrink on a frame that
// small on screen: 1 at full size. `kx` and `ky` turn the frame's local
// units to screen px, per axis; negative where flipped.
function shrinkOf(
  frame: { width: number; height: number },
  kx: number,
  ky: number,
) {
  return Math.min(
    1,
    (frame.width * Math.abs(kx)) / BADGE_FULL_SIDE,
    (frame.height * Math.abs(ky)) / BADGE_FULL_SIDE,
  );
}

// Keeps `badge` the same size and upright on screen, inside the corner of
// `frame` that is top-left on screen; shrinks it on small images.
// `radiusOf` gives a corner's radius in screen px.
export function placeBadge(
  badge: Container,
  frame: { width: number; height: number },
  kx: number,
  ky: number,
  radiusOf: (corner: number) => number,
) {
  const size = shrinkOf(frame, kx, ky);
  // That corner's index (clockwise from top-left), to clear its rounding:
  // the arc is r(1 - 1/√2) in from the corner along the diagonal.
  const corner = kx > 0 ? (ky > 0 ? 0 : 3) : ky > 0 ? 1 : 2;
  const radius = radiusOf(corner);
  // Where the badge's top-left corner goes.
  const offset = BADGE_INSET * size + radius * (1 - Math.SQRT1_2);
  badge.scale.set(size / kx, size / ky);
  badge.position.set(
    -Math.sign(kx) * (frame.width / 2) + offset / kx,
    -Math.sign(ky) * (frame.height / 2) + offset / ky,
  );
}

// Keeps the placeholder's `icon` the same size on screen, at the middle of
// the frame, as `placeBadge` the badge; loads its texture on first use.
export function placeIcon(
  icon: Sprite,
  frame: { width: number; height: number },
  kx: number,
  ky: number,
) {
  if (placeholderIcon) icon.texture = placeholderIcon;
  else void loadPlaceholderIcon();
  const size = shrinkOf(frame, kx, ky);
  const scale = (PLACEHOLDER_ICON_SIZE * size) / PLACEHOLDER_ICON_TEXTURE;
  icon.scale.set(scale / kx, scale / ky);
}
