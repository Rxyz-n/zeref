import { arrangeItems } from "./arrange";
import type { BoardContext } from "./board-context";
import type { BoardItem } from "./board-item";
import type { Point } from "./geometry";
import { nextGridLine } from "./grid";
import {
  ancestorsOf,
  childrenOf,
  flatten,
  frameInset,
  imagesIn,
  itemsBox,
} from "./groups";
import { flipItems, matchHeights, type Block } from "./item-edits";
import { poseOf } from "./item-tween";
import { hitTest } from "./selection";
import type { StructureCommands } from "./structure-commands";
import { zoomOf, type Camera } from "./viewport";

// Screen px the arrow keys move the selection, and with Shift, as in Figma.
// On screen, not on the board, so they feel the same at any zoom: boards of
// large photos are usually viewed far below 100%.
const NUDGE = 1;
const NUDGE_SHIFT = 10;
// Grid cells Shift + arrow moves the selection when snapping to the grid.
const NUDGE_SHIFT_CELLS = 4;

// Commands that move and scale the selection: flip, nudge, arrange, lay out
// in a layout group and match heights.
export function setupArrangeCommands(
  ctx: BoardContext,
  { commitOrder, putInGroup }: StructureCommands,
  // Whether the item is directly in a layout group, which keeps it in its
  // rows; and the selected item the selected image is in.
  isLaidOut: (id: string) => boolean,
  selectedItemOf: (image: BoardItem) => string,
  // Moves the view to `camera`, animated.
  moveCamera: (camera: Camera | null) => void,
) {
  const {
    app,
    host,
    world,
    images,
    groups,
    selected,
    history,
    itemTween,
    selectionIds,
    updateHover,
  } = ctx;
  // Whether the last undo step is a nudge, so a held arrow key's repeats
  // fold into it.
  let nudging = false;
  const flipSelected = (vertical: boolean) => {
    flipItems([...selected], images, groups, vertical);
    history.commit();
  };
  // Moves the selection one step toward the arrow key `code`, further with
  // `shift`, as one undo step with the nudges before it while `repeat`.
  const nudge = (code: string, shift: boolean, repeat: boolean) => {
    const grid = ctx.grid();
    // As a drag: not the items in layout groups. None left, it moves
    // nothing.
    const ids = [...selectionIds()].filter((id) => !isLaidOut(id));
    if (!ids.length) return;
    const moving = [...selected].filter(
      (image) => !isLaidOut(selectedItemOf(image)),
    );
    // Left stays left on screen when the view is flipped.
    const dirX =
      (code === "ArrowLeft" ? -1 : code === "ArrowRight" ? 1 : 0) *
      Math.sign(world.scale.x);
    const dirY = code === "ArrowUp" ? -1 : code === "ArrowDown" ? 1 : 0;
    let dx: number;
    let dy: number;
    if (grid.snap) {
      // To the next grid line, as a drag snaps the box's sides and
      // center.
      const box = itemsBox(ids, images, groups);
      const centerX = (box.left + box.right) / 2;
      const centerY = (box.top + box.bottom) / 2;
      dx = dirX
        ? nextGridLine(
            [box.left, centerX, box.right],
            dirX > 0 ? 1 : -1,
            grid.size,
          )
        : 0;
      dy = dirY
        ? nextGridLine(
            [box.top, centerY, box.bottom],
            dirY > 0 ? 1 : -1,
            grid.size,
          )
        : 0;
      // Shift goes on a few more cells from there.
      if (shift) {
        const extra = (NUDGE_SHIFT_CELLS - 1) * grid.size;
        dx += dirX * extra;
        dy += dirY * extra;
      }
    } else {
      const step = (shift ? NUDGE_SHIFT : NUDGE) / zoomOf(world);
      dx = dirX * step;
      dy = dirY * step;
    }
    for (const image of moving) {
      image.x += dx;
      image.y += dy;
    }
    updateHover();
    // A held key moves as one undo step.
    if (repeat && nudging) history.amend();
    else history.commit();
    nudging = true;
  };
  // Each item, by id, as a block: a group moves and scales as one,
  // keeping its layout.
  const blocksOf = (ids: Iterable<string>): Block[] =>
    [...ids].map((id) => {
      const inside = imagesIn([id], images, groups);
      if (!groups.has(id)) return { images: inside, frame: null };
      return {
        images: inside,
        frame: itemsBox([id], images, groups),
        insets: inside.map((image) => {
          const path = ancestorsOf(image.parentId, groups);
          return path
            .slice(0, path.indexOf(id) + 1)
            .reduce(
              (sum, group) => sum + frameInset(groups.get(group)!.style).y,
              0,
            );
        }),
      };
    });
  // Packs the selected items, or every item at the root when none is
  // selected, into rows as one undo step, then slides the items there.
  // Snaps to the grid when snapping. Does nothing with fewer than 2 to
  // pack.
  const arrangeSelected = (tight: boolean) => {
    const grid = ctx.grid();
    const blocks = blocksOf(
      selected.size
        ? selectionIds()
        : (childrenOf(images, groups).get(null) ?? []),
    );
    if (blocks.length < 2) return;
    const items = blocks.flatMap((block) => block.images);
    const from = items.map(poseOf);
    arrangeItems(blocks, tight, grid.snap ? grid.size : 0);
    history.commit();
    itemTween.start(
      items.map((item, i) => ({ item, from: from[i], to: poseOf(item) })),
    );
  };
  // Lays the selected items out in a new layout group as one undo step,
  // then slides them there: tidies them up tightly as Ctrl/⌘ Alt P does,
  // puts them in a group as Ctrl/⌘ G does, and stacks them in the order
  // placed, the first on top, since z-order is the order of the rows. A
  // plain group selected alone becomes a layout group itself, of its
  // children. Does nothing with none selected, or a layout group alone.
  // Pans the view to the group when it is off screen, keeping the zoom.
  const layoutSelected = () => {
    const units = [...selectionIds()];
    const own = units.length === 1 ? groups.get(units[0]) : undefined;
    if (!units.length || own?.layout) return;
    const ids = own ? (childrenOf(images, groups).get(own.id) ?? []) : units;
    const blocks = blocksOf(ids);
    const items = blocks.flatMap((block) => block.images);
    const from = items.map(poseOf);
    // Its gap and row width; the grid only snaps the group as a whole.
    const arranged = arrangeItems(blocks, true);
    const layout = {
      gapX: arranged.gap,
      gapY: arranged.gap,
      rowWidth: arranged.rowWidth,
      wrapGap: arranged.gap,
    };
    let id: string;
    let order = images;
    if (own) {
      own.layout = layout;
      id = own.id;
      ctx.pick([id]);
    } else ({ id, order } = putInGroup(layout));
    const children = childrenOf(order, groups);
    children.set(
      id,
      arranged.order.map((block) => ids[blocks.indexOf(block)]).reverse(),
    );
    const byId = new Map(images.map((image) => [image.id, image]));
    commitOrder(flatten(children).map((child) => byId.get(child)!));
    // Before the slides put the images back where they were.
    const box = itemsBox([id], images, groups);
    itemTween.start(
      items.map((item, i) => ({ item, from: from[i], to: poseOf(item) })),
    );
    const toScreen = (p: Point) => ({
      x: world.x + p.x * world.scale.x,
      y: world.y + p.y * world.scale.y,
    });
    const a = toScreen({ x: box.left, y: box.top });
    const b = toScreen({ x: box.right, y: box.bottom });
    if (
      Math.min(a.x, b.x) < 0 ||
      Math.min(a.y, b.y) < 0 ||
      Math.max(a.x, b.x) > app.screen.width ||
      Math.max(a.y, b.y) > app.screen.height
    ) {
      moveCamera({
        zoom: zoomOf(world),
        x: app.screen.width / 2 - ((box.left + box.right) / 2) * world.scale.x,
        y: app.screen.height / 2 - ((box.top + box.bottom) / 2) * world.scale.y,
      });
    }
  };
  // Scales the selected items as one undo step, then grows or shrinks
  // the images there: to the height of the selected item under `at`
  // (client coordinates), else to their median height. Each keeps its
  // center, aspect ratio and flip; a group scales as a whole. Does
  // nothing with fewer than 2 selected items.
  const matchHeightSelected = (at: Point | null) => {
    const blocks = blocksOf(selectionIds());
    if (blocks.length < 2) return;
    let to: number | undefined;
    if (at) {
      const rect = host.getBoundingClientRect();
      const hit = hitTest(images, {
        x: (at.x - rect.left - world.x) / world.scale.x,
        y: (at.y - rect.top - world.y) / world.scale.y,
      });
      const index = hit ? blocks.findIndex((b) => b.images.includes(hit)) : -1;
      if (index >= 0) to = index;
    }
    const items = blocks.flatMap((block) => block.images);
    const from = items.map(poseOf);
    matchHeights(blocks, to);
    history.commit();
    itemTween.start(
      items.map((item, i) => ({ item, from: from[i], to: poseOf(item) })),
    );
  };
  return {
    flipSelected,
    nudge,
    arrangeSelected,
    layoutSelected,
    matchHeightSelected,
    // Ends the held nudge: the next one is its own undo step.
    endRun: () => {
      nudging = false;
    },
  };
}

export type ArrangeCommands = ReturnType<typeof setupArrangeCommands>;
