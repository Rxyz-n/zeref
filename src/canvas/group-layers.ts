import { AlphaFilter, Container, Graphics } from "pixi.js";

import type { BoardImage } from "./board-image";
import {
  clipToConvex,
  roundedOutline,
  type Point,
  type Rect,
  type RoundedRect,
} from "./geometry";
import {
  ancestorsOf,
  groupClips,
  groupFrames,
  groupOpacity,
  isStyled,
  styleShapes,
  type Groups,
  type GroupStyle,
} from "./groups";

// As in Figma, a group under 100% opacity fades as one picture: its images
// are drawn together first, so where they overlap the lower ones don't show
// through. Each such group gets a container with an alpha filter, holding
// the views of its images and the containers of such groups in it. A
// group's background and border (see GroupStyle) are drawn just below its
// lowest image, in its container if it has one, so they fade with it.
export function createGroupLayers(world: Container) {
  const layers = new Map<string, Container>();
  // Background and border of each group whose style draws, and the style
  // and frame they were last drawn for.
  const backs = new Map<string, { graphics: Graphics; drawn: string }>();

  // The background and border of the group with `id`, drawn for `style`
  // over `frame`, and cut to `clips`, those of the groups it is in (see
  // groupClips).
  const backOf = (
    id: string,
    style: GroupStyle,
    frame: Rect,
    clips: RoundedRect[],
  ) => {
    let back = backs.get(id);
    if (!back) {
      back = { graphics: new Graphics(), drawn: "" };
      backs.set(id, back);
    }
    const drawn = JSON.stringify([style, frame, clips]);
    if (back.drawn !== drawn) {
      back.drawn = drawn;
      const { graphics } = back;
      graphics.clear();
      const { radius, border } = styleShapes(style, frame);
      if (clips.length) {
        // As convex polygons cut to them, as the images are.
        const outlines = clips.map(roundedOutline);
        const cut = (points: Point[]) =>
          outlines.reduce((rest, clip) => clipToConvex(rest, clip), points);
        const outer = roundedOutline({ ...frame, radius });
        const fill = cut(outer);
        if (style.fillOpacity > 0 && fill.length >= 3) {
          graphics
            .poly(fill)
            .fill({ color: style.fill, alpha: style.fillOpacity });
        }
        if (border) {
          const { line } = border;
          const inner = roundedOutline({
            left: frame.left + line,
            top: frame.top + line,
            right: frame.right - line,
            bottom: frame.bottom - line,
            radius: Math.max(radius - line, 0),
          });
          // In pieces from its outer edge to its inner one: as a shape
          // with a hole it wouldn't triangulate where a clip cuts across
          // it, as the hole touches the outside there.
          outer.forEach((p, i) => {
            const j = (i + 1) % outer.length;
            const piece = cut([p, outer[j], inner[j], inner[i]]);
            if (piece.length >= 3) {
              graphics.poly(piece).fill({ color: style.stroke });
            }
          });
        }
        return graphics;
      }
      if (style.fillOpacity > 0) {
        graphics
          .roundRect(
            frame.left,
            frame.top,
            frame.right - frame.left,
            frame.bottom - frame.top,
            radius,
          )
          .fill({ color: style.fill, alpha: style.fillOpacity });
      }
      if (border) {
        graphics
          .roundRect(
            border.left,
            border.top,
            border.width,
            border.height,
            border.radius,
          )
          .stroke({ width: border.line, color: style.stroke });
      }
    }
    return back.graphics;
  };

  const drop = (id: string) => {
    // Its views go back where they belong, or are off the board.
    layers.get(id)!.destroy();
    layers.delete(id);
  };

  // Puts every image's view where it belongs, in the order of `images`, and
  // sets its `groupOpacity` to what no container applies and its
  // `groupClips`. `top`, the image being cropped or the images of a child
  // dragged in its layout group, is drawn above everything, straight in
  // `world`, each faded by its groups on its own and not cut by them; so
  // are the backgrounds of groups with only such images.
  const update = (images: BoardImage[], groups: Groups, top: BoardImage[]) => {
    const above = new Set(top);
    const frames = groupFrames(images, groups);
    // Groups whose background is placed.
    const placed = new Set<string>();
    // Children of `world` and of each container, as they should be.
    const lists = new Map<Container, Container[]>([[world, []]]);
    // Groups the current image is in, outermost first, with their
    // containers; null for an opaque one.
    const open: { id: string; layer: Container | null }[] = [];
    // Children of the innermost container the current image is in.
    const inner = () =>
      lists.get(open.findLast(({ layer }) => layer)?.layer ?? world)!;
    for (const image of images) {
      if (above.has(image)) {
        image.groupOpacity = groupOpacity(image.parentId, groups);
        image.groupClips = [];
        continue;
      }
      const path = ancestorsOf(image.parentId, groups).reverse();
      let depth = 0;
      while (
        depth < open.length &&
        depth < path.length &&
        open[depth].id === path[depth]
      ) {
        depth++;
      }
      open.length = depth;
      for (const id of path.slice(depth)) {
        const { opacity, style } = groups.get(id)!;
        let layer: Container | null = null;
        if (opacity < 1) {
          layer = layers.get(id) ?? null;
          if (!layer) {
            layer = new Container({
              filters: [
                // At the screen's resolution, or the images would blur.
                new AlphaFilter({
                  alpha: opacity,
                  resolution: "inherit",
                  antialias: "inherit",
                }),
              ],
            });
            layers.set(id, layer);
          }
          (layer.filters as AlphaFilter[])[0].alpha = opacity;
          // Each group's images are next to each other in `images`; a
          // group seen again would keep its place, where its lowest image
          // is.
          if (!lists.has(layer)) {
            inner().push(layer);
            lists.set(layer, []);
          }
        }
        open.push({ id, layer });
        const frame = frames.get(id);
        if (frame && isStyled(style) && !placed.has(id)) {
          const clips = groupClips(groups.get(id)!.parentId, groups, frames);
          const back = backOf(id, style, frame, clips);
          back.alpha = 1;
          inner().push(back);
          placed.add(id);
        }
      }
      inner().push(image.view);
      image.groupOpacity = 1;
      image.groupClips = groupClips(image.parentId, groups, frames);
    }
    for (const image of top) {
      for (const id of ancestorsOf(image.parentId, groups).reverse()) {
        const frame = frames.get(id);
        const { style } = groups.get(id)!;
        if (!frame || !isStyled(style) || placed.has(id)) continue;
        const back = backOf(id, style, frame, []);
        back.alpha = groupOpacity(id, groups);
        lists.get(world)!.push(back);
        placed.add(id);
      }
      lists.get(world)!.push(image.view);
    }
    for (const [id, layer] of [...layers]) if (!lists.has(layer)) drop(id);
    for (const [id, { graphics }] of [...backs]) {
      if (placed.has(id)) continue;
      graphics.destroy();
      backs.delete(id);
    }
    for (const [parent, list] of lists) {
      const { children } = parent;
      if (
        children.length === list.length &&
        list.every((child, i) => children[i] === child)
      ) {
        continue;
      }
      parent.removeChildren();
      for (const child of list) parent.addChild(child);
    }
  };

  return { update };
}
