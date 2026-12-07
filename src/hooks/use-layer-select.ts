import { useRef, type MouseEvent } from "react";

import { ancestorsIn, type LayerTree } from "@/hooks/use-layer-tree";
import { isMac } from "@/lib/platform";
import { useBoardStore } from "@/stores/board";

// Click selection of the layers panel's rows, like Figma: click selects
// only the row (a group row, the whole group), Ctrl (⌘ on Mac) adds or
// removes it, and Shift selects the rows in view from the anchor to it.
// Without an anchor in the selection (e.g. selected on the board), the range
// starts at the topmost selected row. A group and an item in it are never
// selected both: Ctrl + click takes off the other, and a Shift range keeps
// the group.
export function useLayerSelect(tree: LayerTree) {
  const canvas = useBoardStore((s) => s.canvas);
  // Row last clicked without Shift: where a Shift + click range starts.
  const anchorRef = useRef<string | null>(null);

  return (e: MouseEvent, id: string) => {
    if (!canvas) return;
    const { rows, selection, units } = tree;
    const anchor =
      anchorRef.current && selection.get(anchorRef.current) === "selected"
        ? anchorRef.current
        : units[0];
    if (e.shiftKey && anchor) {
      const indexOf = (row: string) => rows.findIndex((r) => r.id === row);
      // An anchor hidden in a collapsed group starts at the group's row.
      const from = [anchor, ...ancestorsIn(tree, anchor)]
        .map(indexOf)
        .find((i) => i >= 0)!;
      const to = indexOf(id);
      const range = new Set(
        rows
          .slice(Math.min(from, to), Math.max(from, to) + 1)
          .map((row) => row.id),
      );
      canvas.selectItems(
        [...range].filter(
          (row) => !ancestorsIn(tree, row).some((at) => range.has(at)),
        ),
      );
      return;
    }
    anchorRef.current = id;
    if (!(isMac ? e.metaKey : e.ctrlKey)) canvas.selectItems([id]);
    else if (units.includes(id)) {
      canvas.selectItems(units.filter((other) => other !== id));
    } else {
      // Not with a group it is in, nor with what is in it.
      const ancestors = ancestorsIn(tree, id);
      canvas.selectItems([
        ...units.filter(
          (other) =>
            !ancestors.includes(other) &&
            !ancestorsIn(tree, other).includes(id),
        ),
        id,
      ]);
    }
  };
}
