import { ChevronDown as IconChevronDown } from "pulsoicon-react/icons/chevron-down";
import { ChevronRight as IconChevronRight } from "pulsoicon-react/icons/chevron-right";
import { Folder as IconFolder } from "pulsoicon-react/icons/folder";
import { Gif as IconGif } from "pulsoicon-react/icons/gif";
import { Image as IconImage } from "pulsoicon-react/icons/image";
import { LayoutGrid as IconGrid } from "pulsoicon-react/icons/layout-grid";
import { Type as IconTextT } from "pulsoicon-react/icons/type";
import { Video as IconVideo } from "pulsoicon-react/icons/video";
import { useRef, useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";

import { Input } from "@/components/form/input";
import type { LayerRow, RowSelection } from "@/hooks/use-layer-tree";
import { cn } from "@/lib/cn";

const ITEM_ICONS: Record<LayerRow["type"], typeof IconImage> = {
  image: IconImage,
  video: IconVideo,
  text: IconTextT,
  group: IconFolder,
};

// Px; matches the row's `h-7`.
export const HIERARCHY_ROW_HEIGHT = 28;
// Px from the row's left to the expand button at the root, and more per
// level of groups.
export const HIERARCHY_PADDING = 8;
export const HIERARCHY_INDENT = 12;
// Px the expand button takes before the icon; every row keeps it, so icons
// line up.
export const HIERARCHY_EXPAND_WIDTH = 14;

export interface HierarchyRowProps extends ComponentProps<"button"> {
  item: LayerRow;
  selection: RowSelection;
  // Adjacent highlighted rows join into one block, rounded only at its ends.
  joinsAbove: boolean;
  joinsBelow: boolean;
  // Px from the list's top. The list is virtual, so rows are placed, not
  // stacked.
  top: number;
  // Dragged rows would drop into this group.
  dropInto: boolean;
  // Groups: shows or hides its children.
  onToggle: () => void;
  // Shows a field to rename the item in place; `onRename` gets the new name
  // (Enter or blur), trimmed, or null (Escape).
  renaming: boolean;
  onRename: (name: string | null) => void;
}

// One row of the layers panel: indented by its depth, an expand button on
// groups, the item's type icon and name. Other props go to the row's button.
export function HierarchyRow({
  item,
  selection,
  joinsAbove,
  joinsBelow,
  top,
  dropInto,
  onToggle,
  renaming,
  onRename,
  className,
  ...props
}: HierarchyRowProps) {
  const { t } = useTranslation();
  const Icon = item.animated
    ? IconGif
    : item.layout
      ? IconGrid
      : ITEM_ICONS[item.type];
  const indent = HIERARCHY_PADDING + item.depth * HIERARCHY_INDENT;
  const name = item.name || t(`board.itemType.${item.type}`);
  // Text being typed while renaming; null until typing, so the field starts
  // from the current name.
  const [draft, setDraft] = useState<string | null>(null);
  // Set by Escape so the blur that follows discards the draft.
  const cancelRef = useRef(false);

  return (
    <li data-id={item.id} className="absolute inset-x-0" style={{ top }}>
      <button
        type="button"
        aria-pressed={selection === "selected"}
        className={cn(
          "flex h-7 w-full items-center gap-2 rounded-sm pr-2 text-[0.6875rem] outline-none focus-visible:ring-3 focus-visible:ring-iris-400",
          selection === "selected"
            ? "bg-iris-500/25"
            : selection === "inside"
              ? "bg-iris-500/10"
              : "hover:bg-zinc-700",
          joinsAbove && "rounded-t-none",
          joinsBelow && "rounded-b-none",
          dropInto && "ring-2 ring-iris-400 ring-inset",
          className,
        )}
        style={{ paddingLeft: indent + HIERARCHY_EXPAND_WIDTH }}
        // Keeps focus off the row, so Space and Enter still reach the board
        // instead of clicking it.
        onMouseDown={(e) => e.preventDefault()}
        {...props}
      >
        <Icon animated={false} aria-hidden className="size-3.5 shrink-0" />
        <span className={cn("truncate", renaming && "invisible")}>{name}</span>
      </button>
      {item.expanded !== null && (
        <button
          type="button"
          data-expand
          aria-label={t(item.expanded ? "board.collapse" : "board.expand")}
          aria-expanded={item.expanded}
          className="absolute inset-y-0 flex items-center justify-center rounded-sm text-zinc-400 outline-none hover:text-zinc-100 focus-visible:ring-3 focus-visible:ring-iris-400"
          // Wider than its slot, into the indent, for an easier hit.
          style={{ left: indent - 5, width: HIERARCHY_EXPAND_WIDTH + 6 }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onToggle}
        >
          {/* At the 12 px set's own size, on the pixel grid. */}
          {item.expanded ? (
            <IconChevronDown
              animated={false}
              aria-hidden
              className="size-2.5"
            />
          ) : (
            <IconChevronRight
              animated={false}
              aria-hidden
              className="size-2.5"
            />
          )}
        </button>
      )}
      {renaming && (
        <Input
          size="sm"
          autoFocus
          aria-label={t("board.rename")}
          spellCheck={false}
          value={draft ?? item.name}
          // Over the name: past the icon and its gap, less the field's
          // padding.
          className="absolute top-0.5 right-1 w-auto"
          style={{ left: indent + HIERARCHY_EXPAND_WIDTH + 16 + 8 - 6 }}
          onFocus={(e) => e.currentTarget.select()}
          // The field's own menu, not the list's.
          onContextMenu={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              cancelRef.current = true;
              e.currentTarget.blur();
            }
          }}
          onBlur={() => {
            onRename(cancelRef.current ? null : (draft ?? item.name).trim());
            cancelRef.current = false;
            setDraft(null);
          }}
        />
      )}
    </li>
  );
}
