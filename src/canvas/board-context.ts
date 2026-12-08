import type { Application, Container } from "pixi.js";

import type { GridConfig } from "@/lib/grid";

import type { BoardItem } from "./board-item";
import type { Groups } from "./groups";
import type { History } from "./history";
import type { ItemTween } from "./item-tween";
import type { Layouts } from "./layout-groups";
import type { BoardCanvasEvents } from "./types";

// What the parts of a mounted board canvas share (see mountBoardCanvas).
export interface BoardContext {
  app: Application;
  host: HTMLElement;
  // Holds every board item; pan and zoom transform it.
  world: Container;
  images: BoardItem[];
  groups: Groups;
  selected: Set<BoardItem>;
  history: History;
  layouts: Layouts;
  itemTween: ItemTween;
  events: BoardCanvasEvents;
  // Aborts once the canvas is destroyed.
  signal: AbortSignal;
  grid(): GridConfig;
  // Whether a pointer is pressed: a drag in progress would commit over a
  // change, as over undo.
  isPressed(): boolean;
  // What the selection holds as whole items, by id.
  selectionIds(): ReadonlySet<string>;
  // Group an item, by id, is in; null at the root.
  parentOf(id: string): string | null;
  // Notes that the selection, as it is, stands for the items `ids`.
  pick(ids: string[]): void;
  // Finds the hovered image again.
  updateHover(): void;
  requestRender(): void;
}
