import { useRef, useState, type PointerEvent, type RefObject } from "react";

import {
  HIERARCHY_INDENT,
  HIERARCHY_PADDING,
  HIERARCHY_ROW_HEIGHT,
} from "@/components/widget/hierarchy/hierarchy-row";
import { ancestorsIn, type LayerTree } from "@/hooks/use-layer-tree";
import { useBoardStore } from "@/stores/board";

// Screen px a pressed row moves before it drags.
const DRAG_THRESHOLD = 3;
// Screen px from the list's top or bottom where a drag scrolls it.
const SCROLL_EDGE = 24;
// Part of a group row's height at its top and bottom that drops above or
// below it; the middle drops into it.
const GROUP_EDGE = 0.25;

// Where the dragged rows would drop: a line in the gap above row `gap`
// (rows.length: below the last), indented to `depth`, or into the group row
// at `into`; with the group they go in and their index among its other
// children, bottom first.
export type LayerDrop = (
  { type: "line"; gap: number; depth: number } | { type: "into"; row: number }
) & { parentId: string | null; index: number };

// Dragging the layers panel's rows to change z-order and move items into
// and out of groups, like Figma: a row drags the selected rows, or only
// itself when it is not selected. Over the middle of a group row, or just
// below an expanded one, the rows drop into the group, on top; between rows
// of different depths, the pointer's x picks the depth. Not into a dragged
// group. Each drop is one undo step. `listRef` is the
// rows' virtual <ul>, inside the panel's ScrollArea.
export function useLayerDrag(
  tree: LayerTree,
  listRef: RefObject<HTMLUListElement | null>,
) {
  const canvas = useBoardStore((s) => s.canvas);
  const { rows } = tree;
  // Pressed row: where the press started, the pointer now, and once it
  // drags, the ids it moves and the auto scroll frame.
  const dragRef = useRef<{
    id: string;
    startY: number;
    x: number;
    y: number;
    moved: ReadonlySet<string> | null;
    frame: number;
  } | null>(null);
  const [drop, setDrop] = useState<LayerDrop | null>(null);

  // Where the moved rows go in `parentId`: just below its child `sibling`,
  // or on top with null. Null when that is inside a moved group.
  const dropIn = (
    moved: ReadonlySet<string>,
    parentId: string | null,
    sibling: string | null,
  ) => {
    if (
      parentId !== null &&
      [parentId, ...ancestorsIn(tree, parentId)].some((id) => moved.has(id))
    ) {
      return null;
    }
    const children = tree.children.get(parentId) ?? [];
    const under =
      sibling === null
        ? children
        : children.slice(children.indexOf(sibling) + 1);
    // Bottom first: the other children under the drop.
    return { parentId, index: under.filter((id) => !moved.has(id)).length };
  };

  // Drop for the client point, held inside the view so a drop lands where it
  // shows. The list is virtual, so this counts rows rather than measuring
  // them.
  const dropAt = (
    x: number,
    y: number,
    moved: ReadonlySet<string>,
  ): LayerDrop | null => {
    const list = listRef.current!;
    const listRect = list.getBoundingClientRect();
    const view = list
      .closest("[data-slot=scroll-area-viewport]")!
      .getBoundingClientRect();
    const inView = Math.max(view.top, Math.min(y, view.bottom));
    const at = Math.max(
      0,
      Math.min((inView - listRect.top) / HIERARCHY_ROW_HEIGHT, rows.length),
    );
    const i = Math.min(Math.floor(at), rows.length - 1);
    const part = at - i;
    const row = rows[i];
    let gap: number;
    if (row?.type === "group") {
      const into = row.expanded
        ? part >= GROUP_EDGE
        : part >= GROUP_EDGE && part < 1 - GROUP_EDGE;
      if (into) {
        const target = dropIn(moved, row.id, null);
        return target && { type: "into", row: i, ...target };
      }
      gap = part < GROUP_EDGE ? i : i + 1;
    } else gap = part < 0.5 ? i : i + 1;

    const above = rows[gap - 1];
    const below = rows[gap];
    if (!above) {
      const target = dropIn(moved, null, null);
      return target && { type: "line", gap, depth: 0, ...target };
    }
    // Just below an expanded group: on top of its children.
    if (above.expanded) {
      const target = dropIn(moved, above.id, null);
      return target && { type: "line", gap, depth: above.depth + 1, ...target };
    }
    // Between `above` and the row below, any depth from the row below's to
    // `above`'s, by the pointer's x.
    const min = below?.depth ?? 0;
    const depth = Math.max(
      min,
      Math.min(
        Math.round((x - listRect.left - HIERARCHY_PADDING) / HIERARCHY_INDENT),
        above.depth,
      ),
    );
    // The item at that depth that `above` is, or is in.
    const sibling = [above.id, ...ancestorsIn(tree, above.id)][
      above.depth - depth
    ];
    const target = dropIn(moved, tree.parentOf.get(sibling) ?? null, sibling);
    return target && { type: "line", gap, depth, ...target };
  };

  // Scrolls the list while a drag is near or past its top or bottom, faster
  // the further in.
  const autoScroll = () => {
    const drag = dragRef.current;
    const view = listRef.current?.closest("[data-slot=scroll-area-viewport]");
    if (!drag?.moved || !view) return;
    const rect = view.getBoundingClientRect();
    const into =
      Math.min(drag.y - rect.top - SCROLL_EDGE, 0) +
      Math.max(drag.y - rect.bottom + SCROLL_EDGE, 0);
    if (into) {
      view.scrollTop += Math.max(-SCROLL_EDGE, Math.min(into, SCROLL_EDGE)) / 2;
      setDrop(dropAt(drag.x, drag.y, drag.moved));
    }
    drag.frame = requestAnimationFrame(autoScroll);
  };

  const endDrag = () => {
    if (dragRef.current) cancelAnimationFrame(dragRef.current.frame);
    dragRef.current = null;
    setDrop(null);
  };

  return {
    drop,
    // Handlers for the list, which outlives the rows it scrolls out of view.
    // Rows carry their item's id in `data-id`; the expand buttons and the
    // rename field don't drag.
    listProps: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        const target = e.target instanceof Element ? e.target : null;
        const row = target?.closest<HTMLElement>("[data-id]");
        dragRef.current =
          e.button === 0 &&
          row?.dataset.id &&
          !target?.closest("[data-expand], input")
            ? {
                id: row.dataset.id,
                startY: e.clientY,
                x: e.clientX,
                y: e.clientY,
                moved: null,
                frame: 0,
              }
            : null;
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const drag = dragRef.current;
        if (!drag) return;
        // Released outside the list before it dragged.
        if (e.buttons === 0) {
          endDrag();
          return;
        }
        drag.x = e.clientX;
        drag.y = e.clientY;
        if (!drag.moved) {
          if (Math.abs(drag.y - drag.startY) < DRAG_THRESHOLD) return;
          if (tree.selection.get(drag.id) === "selected") {
            drag.moved = new Set(tree.units);
          } else if (canvas?.selectItems([drag.id])) {
            drag.moved = new Set([drag.id]);
          } else {
            endDrag();
            return;
          }
          // Only now: the list then gets the pointer wherever it goes, and
          // the release clicks the list instead of the row.
          e.currentTarget.setPointerCapture(e.pointerId);
          autoScroll();
        }
        setDrop(dropAt(drag.x, drag.y, drag.moved));
      },
      onPointerUp: (e: PointerEvent<HTMLElement>) => {
        const moved = dragRef.current?.moved;
        const target = moved && dropAt(e.clientX, e.clientY, moved);
        if (target) canvas?.moveSelection(target.parentId, target.index);
        endDrag();
      },
      onLostPointerCapture: endDrag,
    },
  };
}
