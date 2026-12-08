import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/overlay/context-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ItemContextMenu } from "@/components/widget/context-menu/item-context-menu";
import {
  HIERARCHY_EXPAND_WIDTH,
  HIERARCHY_INDENT,
  HIERARCHY_PADDING,
  HIERARCHY_ROW_HEIGHT,
  HierarchyRow,
} from "@/components/widget/hierarchy/hierarchy-row";
import { useLayerDrag } from "@/hooks/use-layer-drag";
import { useLayerSelect } from "@/hooks/use-layer-select";
import { ancestorsIn, useLayerTree } from "@/hooks/use-layer-tree";
import { useVirtualList } from "@/hooks/use-virtual-list";
import { cn } from "@/lib/cn";
import { isTextField } from "@/lib/dom";
import { matchesShortcut, SHORTCUTS } from "@/lib/shortcuts";
import { useBoardStore } from "@/stores/board";

// Layers panel, floating at the left of the viewport. Toggled only by its
// shortcut or the View menu: it stays open on outside clicks and Escape, so
// canvas keys keep working. A plain <aside>, not a Radix/vaul drawer: those swallow Escape.
// Groups show as a tree, collapsed at first; which are expanded is not
// saved. Double-clicking a row fits its item on screen. Right-clicking a row
// opens the board's item menu for the selection, as on the board, plus
// Rename.
export function Hierarchy() {
  const { t } = useTranslation();
  const open = useBoardStore((s) => s.hierarchyOpen);
  const toggleHierarchy = useBoardStore((s) => s.toggleHierarchy);
  const items = useBoardStore((s) => s.items);
  const selectedUnits = useBoardStore((s) => s.selectedUnits);
  const canvas = useBoardStore((s) => s.canvas);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // Group whose name is being edited.
  const [renaming, setRenaming] = useState<string | null>(null);
  // Row the context menu was opened on.
  const [menuRow, setMenuRow] = useState<string | null>(null);
  // Runs once the context menu has closed and let go of focus.
  const afterCloseRef = useRef<(() => void) | null>(null);
  const tree = useLayerTree(items, selectedUnits, expanded);
  const { rows, selection, units } = tree;
  const listRef = useRef<HTMLUListElement>(null);
  const selectRow = useLayerSelect(tree);
  const drag = useLayerDrag(tree, listRef);
  // Selection last scrolled to while open; null once closed, so opening
  // scrolls again.
  const scrolledRef = useRef<ReadonlySet<string> | null>(null);

  // When the selection changes, or the panel opens, expands the groups the
  // selected rows are in, as in Figma. Only then: collapsing a group keeps it
  // collapsed.
  const revealFor = open ? selectedUnits : null;
  const [revealed, setRevealed] = useState(revealFor);
  if (revealed !== revealFor) {
    setRevealed(revealFor);
    const hidden = revealFor
      ? units.flatMap((id) =>
          ancestorsIn(tree, id).filter((group) => !expanded.has(group)),
        )
      : [];
    if (hidden.length) setExpanded(new Set([...expanded, ...hidden]));
  }
  // Only the rows in view are rendered, for boards with many items.
  const { start, end } = useVirtualList(
    listRef,
    rows.length,
    HIERARCHY_ROW_HEIGHT,
  );

  // Then scrolls to the topmost selected row unless a selected row is
  // already in view: a click in the list doesn't move it, a selection on
  // the board does.
  useEffect(() => {
    if (!open) scrolledRef.current = null;
    // Counts rows rather than measuring them: most are not rendered.
    const list = listRef.current;
    if (!open || !list || scrolledRef.current === selectedUnits) return;
    const view = list.closest("[data-slot=scroll-area-viewport]")!;
    // Px from the list's top to each selected row's top, top first.
    const tops = rows.flatMap((row, i) =>
      selection.get(row.id) === "selected" ? [i * HIERARCHY_ROW_HEIGHT] : [],
    );
    // Not until the groups expanded above show their rows.
    if (tops.length < units.length) return;
    scrolledRef.current = selectedUnits;
    // Top and bottom of the view, in px from the list's top.
    const top =
      view.getBoundingClientRect().top - list.getBoundingClientRect().top;
    const bottom = top + view.clientHeight;
    const inView = tops.some(
      (rowTop) => rowTop + HIERARCHY_ROW_HEIGHT > top && rowTop < bottom,
    );
    if (!tops.length || inView) return;
    const first = Math.min(...tops);
    view.scrollTop +=
      first < top ? first - top : first + HIERARCHY_ROW_HEIGHT - bottom;
  }, [open, selectedUnits, rows, selection, units]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!matchesShortcut(e, SHORTCUTS.toggleHierarchy)) return;
      if (isTextField(e.target)) return;
      e.preventDefault();
      if (e.repeat) return;
      toggleHierarchy();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleHierarchy]);

  return (
    <aside
      aria-label={t("board.hierarchy")}
      className={cn(
        "fixed inset-y-3 left-3 z-40 flex w-60 cursor-default flex-col rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-100 shadow-lg select-none",
        // `visibility` flips after the slide out, so a closed panel can't take focus.
        "transition-[translate,visibility] ease-out motion-reduce:transition-[opacity,visibility]",
        open
          ? "duration-250"
          : "invisible -translate-x-[calc(100%+0.75rem)] duration-150 motion-reduce:translate-x-0 motion-reduce:opacity-0",
      )}
      // Pressing anywhere in the panel but a row (or the scrollbar) clears
      // the selection, like empty space on the board. On press, not click: a
      // press on a row released elsewhere clicks their common parent. Not in
      // the rows' context menu: portaled out, its events still bubble here.
      onPointerDown={(e) => {
        if (
          e.button === 0 &&
          e.target instanceof Element &&
          e.currentTarget.contains(e.target) &&
          !e.target.closest("button, input, [data-slot=scroll-area-scrollbar]")
        )
          canvas?.selectItems([]);
      }}
    >
      <h2 className="border-b border-zinc-600 px-3 py-2 text-sm font-semibold">
        {t("board.hierarchy")}
      </h2>
      {/* `block` in place of Radix's `display: table`, so the rows keep the
        panel width and long names truncate. */}
      <ScrollArea className="min-h-0 flex-1 [&>[data-slot=scroll-area-viewport]>div]:block!">
        <div className="p-1">
          <ContextMenu>
            <ContextMenuTrigger
              asChild
              // Like the board: a row not selected becomes the selection.
              // Off the rows, no menu.
              onContextMenu={(e) => {
                const id =
                  e.target instanceof Element &&
                  e.target.closest<HTMLElement>("[data-id]")?.dataset.id;
                const row = id && rows.find((r) => r.id === id);
                if (!row) {
                  e.preventDefault();
                  return;
                }
                if (selection.get(row.id) !== "selected") {
                  canvas?.selectItems([row.id]);
                }
                setMenuRow(row.id);
              }}
            >
              <ul
                ref={listRef}
                className="relative"
                style={{ height: rows.length * HIERARCHY_ROW_HEIGHT }}
                onPointerLeave={() => canvas?.hoverItem(null)}
                {...drag.listProps}
              >
                {rows.slice(start, end).map((item, j) => {
                  const i = start + j;
                  const highlighted = (row = rows[i]) =>
                    row !== undefined && selection.get(row.id) !== null;
                  return (
                    <HierarchyRow
                      key={item.id}
                      item={item}
                      selection={selection.get(item.id) ?? null}
                      joinsAbove={highlighted() && highlighted(rows[i - 1])}
                      joinsBelow={highlighted() && highlighted(rows[i + 1])}
                      top={i * HIERARCHY_ROW_HEIGHT}
                      dropInto={
                        drag.drop?.type === "into" && drag.drop.row === i
                      }
                      onToggle={() => {
                        const next = new Set(expanded);
                        if (!next.delete(item.id)) next.add(item.id);
                        setExpanded(next);
                      }}
                      renaming={renaming === item.id}
                      onRename={(name) => {
                        setRenaming(null);
                        // An empty name is discarded, as the board's. So is
                        // one left as it was: a text would keep its first
                        // line as its name after the text changes.
                        if (name && name !== item.name) {
                          canvas?.renameItem(item.id, name);
                        }
                      }}
                      onPointerEnter={() => canvas?.hoverItem(item.id)}
                      onClick={(e) => selectRow(e, item.id)}
                      // Fits the item on screen, a group too.
                      onDoubleClick={() => {
                        if (canvas?.selectItems([item.id])) {
                          canvas.fitSelection();
                        }
                      }}
                    />
                  );
                })}
                {/* Where the dragged rows would drop, centered on the gap and
              indented to the depth they would go in at. */}
                {drag.drop?.type === "line" && (
                  <li
                    aria-hidden
                    className="pointer-events-none absolute right-0 z-10 h-0.5 -translate-y-1/2 rounded-full bg-iris-400"
                    style={{
                      top: drag.drop.gap * HIERARCHY_ROW_HEIGHT,
                      left:
                        HIERARCHY_PADDING +
                        drag.drop.depth * HIERARCHY_INDENT +
                        HIERARCHY_EXPAND_WIDTH,
                    }}
                  />
                )}
              </ul>
            </ContextMenuTrigger>
            <ContextMenuContent
              // Rows take no focus to return to. Rename focuses its field
              // only now: while open, the menu traps focus.
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                afterCloseRef.current?.();
                afterCloseRef.current = null;
              }}
            >
              <ContextMenuItem
                onSelect={() =>
                  (afterCloseRef.current = () => setRenaming(menuRow))
                }
              >
                {t("board.rename")}
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ItemContextMenu
                onAfterClose={(action) => (afterCloseRef.current = action)}
              />
            </ContextMenuContent>
          </ContextMenu>
        </div>
      </ScrollArea>
    </aside>
  );
}
