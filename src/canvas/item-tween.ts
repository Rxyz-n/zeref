import type { BoardItem } from "./board-item";

// Same as the camera's, so view and item moves feel alike.
const DURATION = 300;

// What the tween animates: center and scale.
export interface ItemPose {
  x: number;
  y: number;
  sx: number;
  sy: number;
}

export interface ItemMove {
  item: BoardItem;
  from: ItemPose;
  to: ItemPose;
}

export const poseOf = (item: BoardItem): ItemPose => ({
  x: item.x,
  y: item.y,
  sx: item.sx,
  sy: item.sy,
});

// Moves and scales items from one pose to another over DURATION ms. Driven
// by the render loop: call `step` before each frame is drawn. The items hold
// the in-between poses, so call `finish` before anything else reads or
// changes them for good (a commit, a drag).
export function createItemTween() {
  // Each move with when it started.
  let tween: (ItemMove & { start: number })[] | null = null;

  const place = ({ item, from, to }: ItemMove, e: number) => {
    item.x = from.x + (to.x - from.x) * e;
    item.y = from.y + (to.y - from.y) * e;
    item.sx = from.sx + (to.sx - from.sx) * e;
    item.sy = from.sy + (to.sy - from.sy) * e;
  };

  return {
    // Puts the items at `from` and starts moving them to `to`. An item
    // already moving to the same `to` keeps its move, so calling this on
    // every pointer move doesn't restart the easing. Reduce Motion puts them
    // at `to` at once.
    start: (moves: ItemMove[]) => {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        for (const move of moves) place(move, 1);
        return;
      }
      const now = performance.now();
      const running = new Map(tween?.map((move) => [move.item, move]));
      tween = moves.map((move) => {
        const same = running.get(move.item);
        const { to } = move;
        if (
          same &&
          same.to.x === to.x &&
          same.to.y === to.y &&
          same.to.sx === to.sx &&
          same.to.sy === to.sy
        ) {
          return same;
        }
        place(move, 0);
        return { ...move, start: now };
      });
    },
    // Slides each item from `from` to where it is now, alongside the moves
    // in progress; an item already moving keeps its move.
    add: (from: Map<BoardItem, ItemPose>) => {
      const moving = new Set(tween?.map((move) => move.item));
      const moves = [...from]
        .filter(([item]) => !moving.has(item))
        .map(([item, pose]) => ({ item, from: pose, to: poseOf(item) }));
      if (!moves.length) return;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const now = performance.now();
      for (const move of moves) place(move, 0);
      tween = [
        ...(tween ?? []),
        ...moves.map((move) => ({ ...move, start: now })),
      ];
    },
    // Whether a move is in progress; false again on the frame it lands.
    running: () => tween !== null,
    // Puts the items where the move in progress ends.
    finish: () => {
      if (!tween) return;
      for (const move of tween) place(move, 1);
      tween = null;
    },
    // Moves the items to where they are at `now`. Returns whether they
    // moved, so the caller renders again until a frame after they land.
    step: (now: number) => {
      if (!tween) return false;
      tween = tween.filter((move) => {
        const t = (now - move.start) / DURATION;
        if (t >= 1) {
          // Lands exactly, free of rounding.
          place(move, 1);
          return false;
        }
        // easeOutQuint: moves at once, settles gently.
        place(move, 1 - (1 - t) ** 5);
        return true;
      });
      if (tween.length === 0) tween = null;
      return true;
    },
  };
}

export type ItemTween = ReturnType<typeof createItemTween>;
