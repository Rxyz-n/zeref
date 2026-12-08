import type { BoardContext } from "./board-context";
import type { BoardItem } from "./board-item";
import {
  ancestorsOf,
  childrenOf,
  flatten,
  NO_STYLE,
  reorderInParents,
  type GroupLayout,
} from "./groups";

// Commands on the selection's place in the layers: delete, bring forward
// or back, group, ungroup and move into a group.
export function setupStructureCommands(ctx: BoardContext) {
  const {
    world,
    images,
    groups,
    selected,
    history,
    selectionIds,
    updateHover,
  } = ctx;
  // Takes the selection off the board as one undo step.
  const removeSelected = () => {
    // The commit destroys them; undo makes them again from the doc.
    const removed = [...selected];
    for (const image of removed) {
      images.splice(images.indexOf(image), 1);
      world.removeChild(image.view);
    }
    selected.clear();
    updateHover();
    history.commit(removed);
  };
  // Puts the images in `order` and commits it as one undo step.
  const commitOrder = (order: BoardItem[]) => {
    images.splice(0, images.length, ...order);
    // Re-adding moves it to the top, so this rebuilds the z-order.
    for (const image of images) world.addChild(image.view);
    updateHover();
    history.commit();
  };
  // As in Figma: moves each selected item one step up or down among the
  // items of its group, past the next unselected one. Selected items
  // next to each other move as a block, and one already at the top or
  // bottom stays. A group selected whole moves as one item.
  const stepSelected = (forward: boolean) => {
    commitOrder(
      reorderInParents(images, groups, selectionIds(), (ids, isSelected) => {
        // Walks from the side the items move toward, so each swap
        // carries the unselected item along past the whole block.
        const order = forward ? [...ids].reverse() : [...ids];
        for (let i = 1; i < order.length; i++) {
          if (!isSelected(order[i]) || isSelected(order[i - 1])) continue;
          [order[i - 1], order[i]] = [order[i], order[i - 1]];
        }
        return forward ? order.reverse() : order;
      }),
    );
  };
  // As in Figma: moves the selection above or below every other item of
  // its group, keeping its own order.
  const reorderSelected = (toFront: boolean) => {
    commitOrder(
      reorderInParents(images, groups, selectionIds(), (ids, isSelected) => {
        const moved = ids.filter(isSelected);
        const rest = ids.filter((id) => !isSelected(id));
        return toFront ? [...rest, ...moved] : [...moved, ...rest];
      }),
    );
  };
  // As in Figma: "Group 1", "Group 2"…, after the highest number taken;
  // "Layout group 1"… for a layout group. Board data, not UI text, so
  // the same in every language.
  const nextGroupName = (layout: boolean) => {
    const prefix = layout ? "Layout group" : "Group";
    const taken = [...groups.values()].map(({ name }) =>
      Number(new RegExp(`^${prefix} (\\d+)$`).exec(name)?.[1] ?? 0),
    );
    return `${prefix} ${Math.max(0, ...taken) + 1}`;
  };
  // As in Figma: puts the selection in a new group, where its topmost
  // item is, in the group that item is in, and selects it. The items
  // keep their order; unselected ones between them end up below the
  // group. A group selected whole goes in as one item. Returns the
  // group's id and the images in their new order, not yet committed.
  const putInGroup = (layout: GroupLayout | null) => {
    const units = selectionIds();
    const topmost = images.findLast((image) => selected.has(image))!;
    // The unit the topmost image belongs to: it, or a group it is in.
    const top = [topmost.id, ...ancestorsOf(topmost.parentId, groups)].find(
      (id) => units.has(id),
    )!;
    const parentOf = (id: string) =>
      groups.has(id)
        ? groups.get(id)!.parentId
        : images.find((image) => image.id === id)!.parentId;
    const group = {
      id: crypto.randomUUID(),
      parentId: parentOf(top),
      name: nextGroupName(layout !== null),
      opacity: 1,
      layout,
      style: NO_STYLE,
    };
    for (const image of images) {
      if (units.has(image.id)) image.parentId = group.id;
    }
    for (const id of units) {
      const inner = groups.get(id);
      if (inner) inner.parentId = group.id;
    }
    groups.set(group.id, group);
    // The new group is what is selected, even inside a group that has
    // no other images.
    ctx.pick([group.id]);
    // Together, just above the unselected items below the topmost.
    const at = images
      .slice(0, images.indexOf(topmost))
      .filter((image) => !selected.has(image)).length;
    const rest = images.filter((image) => !selected.has(image));
    rest.splice(at, 0, ...images.filter((image) => selected.has(image)));
    return { id: group.id, order: rest };
  };
  // A layout group selected alone becomes a plain group instead, its
  // children staying where they are; one still named as made, "Layout
  // group N", is named as a new group.
  const groupSelected = () => {
    const units = [...selectionIds()];
    const own = units.length === 1 ? groups.get(units[0]) : undefined;
    if (!own?.layout) return commitOrder(putInGroup(null).order);
    own.layout = null;
    if (/^Layout group \d+$/.test(own.name)) own.name = nextGroupName(false);
    commitOrder(images);
  };
  // As in Figma: moves the children of each selected group up into the
  // group's parent, one level only, and selects them in its place;
  // other selected items stay selected. They keep the group's place in
  // the z-order. The commit drops the emptied groups.
  const ungroupSelected = () => {
    const units = [...selectionIds()];
    const ungrouped = units.filter((id) => groups.has(id));
    if (!ungrouped.length) return;
    const children = childrenOf(images, groups);
    const ids = units.flatMap((id) =>
      groups.has(id) ? (children.get(id) ?? []) : [id],
    );
    for (const id of ungrouped) {
      const { parentId } = groups.get(id)!;
      for (const image of images) {
        if (image.parentId === id) image.parentId = parentId;
      }
      for (const group of groups.values()) {
        if (group.parentId === id) group.parentId = parentId;
      }
    }
    ctx.pick(ids);
    updateHover();
    history.commit();
  };
  // Moves the selection into `parentId` at `index` among its other
  // children, keeping its own order.
  const moveSelected = (parentId: string | null, index: number) => {
    const units = selectionIds();
    // Not into itself.
    const into =
      parentId === null
        ? []
        : [
            parentId,
            ...ancestorsOf(groups.get(parentId)?.parentId ?? null, groups),
          ];
    if (into.some((id) => units.has(id))) return;
    // The other children as the layers panel counted them: a group the
    // move empties is still among them, so `index` lands where it showed.
    const others = (childrenOf(images, groups).get(parentId) ?? []).filter(
      (id) => !units.has(id),
    );
    for (const image of images) {
      if (units.has(image.id)) image.parentId = parentId;
    }
    for (const id of units) {
      const group = groups.get(id);
      if (group) group.parentId = parentId;
    }
    // The moved items keep their order among themselves.
    const children = childrenOf(images, groups);
    const siblings = children.get(parentId) ?? [];
    const kept = new Set(siblings);
    children.set(
      parentId,
      others
        .toSpliced(index, 0, ...siblings.filter((id) => units.has(id)))
        // Without the groups the move emptied.
        .filter((id) => kept.has(id)),
    );
    const byId = new Map(images.map((image) => [image.id, image]));
    commitOrder(flatten(children).map((id) => byId.get(id)!));
  };
  return {
    removeSelected,
    commitOrder,
    stepSelected,
    reorderSelected,
    putInGroup,
    groupSelected,
    ungroupSelected,
    moveSelected,
  };
}

export type StructureCommands = ReturnType<typeof setupStructureCommands>;
