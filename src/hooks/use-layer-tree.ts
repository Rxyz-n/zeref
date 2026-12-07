import { useMemo } from "react";

import type { LayerItem } from "@/canvas";

// One row of the layers panel.
export interface LayerRow extends LayerItem {
  // Levels of groups it is in.
  depth: number;
  // Groups only: whether its children show; null for other items.
  expanded: boolean | null;
}

// How a row shows the selection: "selected" when the selection holds it as
// a whole item (see `BoardState.selectedUnits`), "inside" when it is in a
// group that is, null otherwise.
export type RowSelection = "selected" | "inside" | null;

export interface LayerTree {
  // Rows in view: groups that are collapsed hide their children.
  rows: LayerRow[];
  selection: Map<string, RowSelection>;
  // Ids of the rows that are "selected", top first.
  units: string[];
  // Group each item or group is in; null at the root.
  parentOf: Map<string, string | null>;
  // Children of each group, and of the root under null, top first, shown or
  // not.
  children: Map<string | null, string[]>;
}

// Groups `id` is in, from its parent out.
export function ancestorsIn(tree: LayerTree, id: string) {
  const ids: string[] = [];
  for (let at = tree.parentOf.get(id) ?? null; at !== null;) {
    ids.push(at);
    at = tree.parentOf.get(at) ?? null;
  }
  return ids;
}

// The layers panel's tree from the canvas's `items` (depth first, top
// first), the selection's whole items by id, and the ids of the groups
// expanded.
export function useLayerTree(
  items: LayerItem[],
  selectedUnits: ReadonlySet<string>,
  expanded: ReadonlySet<string>,
) {
  return useMemo((): LayerTree => {
    const parentOf = new Map<string, string | null>();
    const children = new Map<string | null, string[]>();
    const depthOf = new Map<string, number>();
    const selection = new Map<string, RowSelection>();
    const units: string[] = [];
    for (const item of items) {
      const { id, parentId } = item;
      parentOf.set(id, parentId);
      const list = children.get(parentId);
      if (list) list.push(id);
      else children.set(parentId, [id]);
      // A group comes before its children.
      depthOf.set(id, parentId === null ? 0 : depthOf.get(parentId)! + 1);
      if (selectedUnits.has(id)) {
        selection.set(id, "selected");
        units.push(id);
      } else {
        const parent = parentId === null ? null : selection.get(parentId);
        selection.set(id, parent ? "inside" : null);
      }
    }

    const shown = new Set<string>();
    const rows: LayerRow[] = [];
    for (const item of items) {
      const { id, parentId } = item;
      if (parentId !== null && !(shown.has(parentId) && expanded.has(parentId)))
        continue;
      shown.add(id);
      rows.push({
        ...item,
        depth: depthOf.get(id)!,
        expanded: item.type === "group" ? expanded.has(id) : null,
      });
    }
    return { rows, selection, units, parentOf, children };
  }, [items, selectedUnits, expanded]);
}
