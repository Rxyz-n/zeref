import type { Container } from "pixi.js";
import * as Y from "yjs";

import {
  boardItems,
  boardRefs,
  itemRefs,
  requireDocVersion,
} from "@/storage/board-doc";

import { BoardImage } from "./board-image";
import type { BoardItem } from "./board-item";
import { BoardText, TEXT_BACKGROUND } from "./board-text";
import {
  childrenOf,
  NO_STYLE,
  resolveParents,
  sortByTree,
  type Groups,
} from "./groups";
import {
  compare,
  editKeys,
  editsOf,
  fieldOf,
  isSame,
  LAYOUT_KEYS,
  layoutOf,
  orderKeys,
  sameValue,
  SETTINGS_KEYS,
  settingsOf,
  STYLE_KEYS,
  styleFields,
  styleOf,
  type GroupFields,
  type ImageEdits,
  type ItemFields,
  type SettingsState,
  type Snapshot,
  type TextEdits,
  type TextFields,
} from "./history-fields";
import type { ImageAsset } from "./image-asset";

// Most undo steps kept; older ones are dropped.
const MAX_STEPS = 100;

// Origins of this tab's own changes to the doc: edits, which are undo
// steps, and playback settings, which are not.
const EDIT = Symbol("edit");
const SETTINGS = Symbol("settings");

// Undo and redo of board item changes, kept in the board's Y.Doc: the doc
// holds the items, the canvas's images show them. Commits write what
// changed on the images since the last commit or sync; undo, redo and
// other changes to the doc come back through `sync`, which updates the
// images from the doc. Selection alone is not a step. `onChange` fires after every commit, undo, redo and sync.
export function createHistory(
  world: Container,
  // Shared with the canvas; changed in place on undo, redo and sync.
  images: BoardItem[],
  groups: Groups,
  selected: Set<BoardItem>,
  doc: Y.Doc,
  // The asset with `assetId`, or whether it is loading or missing from
  // storage; call `onStale` once one loading has loaded or turned out
  // missing. Items show as pending images until then (see
  // BoardImage.pending).
  assetOf: (assetId: string) => ImageAsset | "loading" | "missing",
  onChange: (canUndo: boolean, canRedo: boolean) => void,
  // Fires when the doc changed other than by a commit, undo or redo, or an
  // asset `assetOf` was loading has loaded or turned out missing: `sync`
  // brings the images up to date.
  onStale: () => void,
  // Fires when this tab moved an item off the still frame at `position`,
  // so its stored variants may be unused now.
  onStillReplaced: (assetId: string, position: number) => void,
  // Runs before each commit and amend records the board, after the groups
  // left empty are dropped: lays out the layout groups again.
  beforeCommit: () => void,
  // Runs after undo and redo update the images: lays out the layout groups
  // again where they are now.
  afterRestore: () => void,
) {
  const items = boardItems(doc);
  const undoManager = new Y.UndoManager(items, {
    trackedOrigins: new Set([EDIT]),
    // Steps end where `commit` says, not after a time.
    captureTimeout: Infinity,
  });
  // The board's images by id.
  const byId = new Map<string, BoardItem>();
  // Board as of the last commit, undo, redo or sync.
  let current: Snapshot = { order: [], edits: new Map(), groups: new Map() };
  // Fractional index of each item, as of then.
  let zOf = new Map<string, string>();
  // Each group's parent as the doc holds it, as of then. Differs from the
  // group's `parentId` where the sync broke a parent cycle: commits write
  // it then, or the doc would keep the cycle.
  let docParents = new Map<string, string | null>();
  // Playback settings as saved, by id.
  const saved = new Map<string, SettingsState>();
  // What the items taken off the board used (see `itemRefs`), as saved:
  // undo and redo may bring them back.
  const removedRefs = new Set<string>();
  const noteRemoved = (image: BoardItem) => {
    if (!(image instanceof BoardImage)) return;
    const position = saved.get(image.id)?.position ?? 0;
    for (const ref of itemRefs(image.asset.id, position)) removedRefs.add(ref);
  };
  // Board before the last step, to drop the step when the board ends up as
  // it was.
  let stepBefore = current;
  // Whether the doc has changes the images don't show yet. Starts so: the
  // doc comes loaded.
  let stale = true;
  const changed = () =>
    onChange(
      undoManager.undoStack.length > 0,
      undoManager.redoStack.length > 0,
    );

  const onTransaction = (transaction: Y.Transaction) => {
    const { origin } = transaction;
    if (origin === EDIT || origin === SETTINGS || origin === undoManager) {
      return;
    }
    stale = true;
    onStale();
  };
  doc.on("afterTransaction", onTransaction);

  const capture = (): Snapshot => ({
    order: images.map((image) => image.id),
    edits: new Map(images.map((image) => [image.id, editsOf(image)])),
    groups: new Map(
      [...groups].map(([id, { parentId, name, opacity, layout, style }]) => [
        id,
        { parentId, name, opacity, layout: layout && { ...layout }, style },
      ]),
    ),
  });

  // Before a commit: drops the groups left with no items, and keeps each
  // group's images next to each other in z-order.
  const tidyGroups = () => {
    const kept = new Set<string>();
    const keep = (parentId: string | null) => {
      for (let id = parentId; id !== null && !kept.has(id);) {
        kept.add(id);
        id = groups.get(id)?.parentId ?? null;
      }
    };
    for (const image of images) keep(image.parentId);
    for (const id of groups.keys()) if (!kept.has(id)) groups.delete(id);
    const sorted = sortByTree(images, groups);
    if (sorted.every((image, i) => image === images[i])) return;
    images.splice(0, images.length, ...sorted);
    // Re-adding moves it to the top, so this rebuilds the z-order.
    for (const image of images) world.addChild(image.view);
  };

  // Writes the images' changes since `current` to the doc as one EDIT
  // transaction, and destroys the images taken off the board.
  const write = (next: Snapshot) => {
    const nextIds = new Set(next.order);
    const removed = current.order.filter((id) => !nextIds.has(id));
    const removedGroups = [...current.groups.keys()].filter(
      (id) => !next.groups.has(id),
    );
    // Each parent's children keep their order among themselves.
    const keys = new Map<string, string>();
    for (const ids of childrenOf(images, groups).values()) {
      for (const [id, z] of orderKeys(ids, zOf)) keys.set(id, z);
    }
    doc.transact(() => {
      for (const id of [...removed, ...removedGroups]) items.delete(id);
      for (const [id, group] of next.groups) {
        const { parentId, name, opacity, layout, style } = group;
        const z = keys.get(id);
        const before = current.groups.get(id);
        if (!before) {
          const fields: GroupFields = {
            type: "group",
            z: z ?? zOf.get(id)!,
            parentId,
            ...(name && { name }),
            ...(opacity !== 1 && { opacity }),
            ...layout,
            ...styleFields(style),
          };
          const added = new Y.Map<unknown>();
          for (const [key, value] of Object.entries(fields)) {
            added.set(key, value);
          }
          items.set(id, added);
          // An older app would show its items loose.
          requireDocVersion(doc, 2);
          continue;
        }
        const map = items.get(id);
        // Gone from the doc; the next sync takes it off.
        if (!map) continue;
        if (docParents.get(id) !== parentId) map.set("parentId", parentId);
        if (before.name !== name) map.set("name", name);
        if (before.opacity !== opacity) map.set("opacity", opacity);
        for (const key of LAYOUT_KEYS) {
          const value = layout?.[key];
          if (value === before.layout?.[key]) continue;
          if (value === undefined) map.delete(key);
          else map.set(key, value);
        }
        for (const key of STYLE_KEYS) {
          if (style[key] === before.style[key]) continue;
          if (style[key] === NO_STYLE[key]) map.delete(key);
          else map.set(key, style[key]);
        }
        if (z !== undefined) map.set("z", z);
      }
      for (const image of images) {
        const { id } = image;
        const edits = next.edits.get(id)!;
        const z = keys.get(id);
        if (!current.edits.has(id)) {
          let fields: ItemFields | TextFields;
          if (image instanceof BoardImage) {
            const settings = settingsOf(image);
            fields = {
              type: image.type as ItemFields["type"],
              assetId: image.asset.id,
              name: image.name,
              z: z ?? zOf.get(id)!,
              ...(edits as ImageEdits),
              ...settings,
            };
            saved.set(id, settings);
          } else {
            fields = {
              type: "text",
              name: image.name,
              z: z ?? zOf.get(id)!,
              ...(edits as TextEdits),
            };
            // An older app would read text as an image with no asset.
            requireDocVersion(doc, 3);
          }
          const added = new Y.Map<unknown>();
          for (const [key, value] of Object.entries(fields)) {
            added.set(key, value);
          }
          items.set(id, added);
          continue;
        }
        const map = items.get(id);
        // Gone from the doc; the next sync takes it off.
        if (!map) continue;
        const before = current.edits.get(id)!;
        for (const key of editKeys(edits)) {
          const value = fieldOf(edits, key);
          if (!sameValue(fieldOf(before, key), value)) map.set(key, value);
        }
        if (z !== undefined) map.set("z", z);
      }
    }, EDIT);
    for (const [id, z] of keys) zOf.set(id, z);
    for (const id of removedGroups) zOf.delete(id);
    docParents = new Map(
      [...next.groups].map(([id, { parentId }]) => [id, parentId]),
    );
    for (const id of removed) {
      const image = byId.get(id);
      if (image) noteRemoved(image);
      zOf.delete(id);
      saved.delete(id);
      image?.destroy();
      byId.delete(id);
    }
    for (const image of images) byId.set(image.id, image);
    current = next;
  };

  // Ends a commit or amend: labels the step with the images to select on
  // undo and redo, drops it when the board is back as before it, and keeps
  // at most MAX_STEPS. Returns whether it dropped the step.
  const endStep = (targets?: Iterable<BoardItem>) => {
    const { undoStack } = undoManager;
    if (targets) {
      undoStack.at(-1)?.meta.set(
        "targets",
        [...targets].map((image) => image.id),
      );
    }
    const dropped = isSame(stepBefore, current);
    if (dropped) {
      // Popping would leave the step's writes in the doc, and Yjs would
      // then refuse to restore what the step below overwrote. Undoing
      // takes them out; the board already shows the result.
      undoManager.undo();
      undoManager.redoStack.pop();
    }
    if (undoStack.length > MAX_STEPS) undoStack.shift();
    changed();
    return dropped;
  };

  // The text item `id`, made or updated from its doc fields.
  const syncText = (
    id: string,
    fields: TextFields,
    parentId: string | null,
  ) => {
    let text = byId.get(id) as BoardText | undefined;
    const isNew = !text;
    if (!text) {
      text = new BoardText(fields.text, fields.fontSize, fields.name, id);
      byId.set(id, text);
    }
    Object.assign(text, {
      x: fields.x,
      y: fields.y,
      sx: fields.sx,
      sy: fields.sy,
      rotation: fields.rotation,
      frame: { ...fields.frame },
      radii: [...fields.radii],
      grayscale: fields.grayscale,
      opacity: fields.opacity,
      name: fields.name,
      parentId,
      text: fields.text,
      resize: fields.resize,
      fontSize: fields.fontSize,
      color: fields.color,
      background: fields.background ?? null,
      // Boards from before it was kept: the background's, or the default.
      backgroundColor:
        fields.backgroundColor ?? fields.background ?? TEXT_BACKGROUND,
      align: fields.align,
      verticalAlign: fields.verticalAlign,
      // Missing in boards from before them.
      bold: fields.bold ?? false,
      italic: fields.italic ?? false,
      underline: fields.underline ?? false,
    });
    if (isNew) void text.init();
    return text;
  };

  // Brings the images up to date with the doc: adds, removes, reorders and
  // updates them. Selects the images with `targets` when given; otherwise
  // the selection only loses the images removed.
  const sync = (targets?: string[]) => {
    const all = [...items.entries()].map(([id, map]) => ({
      id,
      fields: map.toJSON() as ItemFields | GroupFields,
    }));
    const parents = resolveParents(
      all.map(({ id, fields }) => ({
        id,
        isGroup: fields.type === "group",
        parentId: fields.parentId ?? null,
      })),
    );
    // Each parent's children by z, then the images depth first.
    const children = new Map<string | null, typeof all>();
    for (const entry of all) {
      const parent = parents.get(entry.id)!;
      const list = children.get(parent);
      if (list) list.push(entry);
      else children.set(parent, [entry]);
    }
    const entries: { id: string; fields: ItemFields | TextFields }[] = [];
    groups.clear();
    const walk = (parent: string | null) => {
      const list = (children.get(parent) ?? []).sort((a, b) =>
        compare(a.fields.z, b.fields.z) === 0
          ? compare(a.id, b.id)
          : compare(a.fields.z, b.fields.z),
      );
      for (const { id, fields } of list) {
        if (fields.type === "group") {
          groups.set(id, {
            id,
            parentId: parent,
            name: fields.name ?? "",
            opacity: fields.opacity ?? 1,
            layout: layoutOf(fields),
            style: styleOf(fields),
          });
          walk(id);
        } else entries.push({ id, fields });
      }
    };
    walk(null);
    const ids = new Set(entries.map((entry) => entry.id));
    for (const image of images) {
      if (ids.has(image.id)) continue;
      world.removeChild(image.view);
      selected.delete(image);
      byId.delete(image.id);
      noteRemoved(image);
      saved.delete(image.id);
      image.destroy();
    }
    const next: BoardItem[] = [];
    for (const { id, fields } of entries) {
      if (fields.type === "text") {
        next.push(syncText(id, fields, parents.get(id)!));
        continue;
      }
      let image = byId.get(id) as BoardImage | undefined;
      const isNew = !image;
      // Its asset, while it has none yet: loaded since, loading or missing.
      const asset = !image || image.isPending ? assetOf(fields.assetId) : null;
      if (!image) {
        image =
          typeof asset === "string"
            ? BoardImage.pending(
                fields.assetId,
                fields.type,
                fields.frame,
                fields.name,
                id,
              )
            : new BoardImage(asset!, fields.name, id);
        byId.set(id, image);
      } else if (asset !== null && typeof asset !== "string") {
        void image.setAsset(asset);
      }
      if (image.isPending) image.missing = asset === "missing";
      Object.assign(image, {
        x: fields.x,
        y: fields.y,
        sx: fields.sx,
        sy: fields.sy,
        rotation: fields.rotation,
        frame: { ...fields.frame },
        content: { ...fields.content },
        radii: [...fields.radii],
        grayscale: fields.grayscale,
        opacity: fields.opacity,
        loop: fields.loop,
        speed: fields.speed,
        muted: fields.muted,
        volume: fields.volume,
        name: fields.name,
        parentId: parents.get(id)!,
      });
      if (isNew) {
        image.position = fields.position;
        // Shows `micro` first while the variant for the zoom loads.
        void image.init();
      } else void image.showStill(fields.position);
      saved.set(id, {
        loop: fields.loop,
        speed: fields.speed,
        muted: fields.muted,
        volume: fields.volume,
        position: fields.position,
      });
      next.push(image);
    }
    images.splice(0, images.length, ...next);
    // Re-adding moves it to the top, so this rebuilds the z-order.
    for (const image of images) world.addChild(image.view);
    if (targets) {
      selected.clear();
      for (const image of images) {
        if (targets.includes(image.id)) selected.add(image);
      }
    }
    zOf = new Map(all.map(({ id, fields }) => [id, fields.z]));
    docParents = new Map(
      all.flatMap(({ id, fields }) =>
        fields.type === "group" ? [[id, fields.parentId ?? null]] : [],
      ),
    );
    current = capture();
    stepBefore = current;
    stale = false;
  };

  // Undoes (`redo` false) or redoes the last step, and writes where laying
  // out the layout groups again moved the items in the same transaction:
  // the step's redo or undo then holds that too, and puts it back. Selects
  // the step's images.
  const restore = (redo: boolean) => {
    const from = redo ? undoManager.redoStack : undoManager.undoStack;
    const step = from.at(-1);
    if (!step) return;
    const targets = step.meta.get("targets") as string[] | undefined;
    try {
      doc.transact(() => {
        if (redo) undoManager.redo();
        else undoManager.undo();
        sync(targets ?? []);
        afterRestore();
        const next = capture();
        if (!isSame(current, next)) write(next);
        // Yjs files the transaction as the step's redo or undo only while
        // this says so, and `undo` and `redo` cleared it when they returned.
        if (redo) undoManager.redoing = true;
        else undoManager.undoing = true;
      }, undoManager);
    } finally {
      undoManager.undoing = false;
      undoManager.redoing = false;
    }
    (redo ? undoManager.undoStack : undoManager.redoStack)
      .at(-1)
      ?.meta.set("targets", targets);
    stepBefore = current;
    changed();
  };

  return {
    // Records the board's changes since the last commit as one step, if
    // there are any. `targets` defaults to the selection. Returns whether a
    // step was added.
    commit(targets: Iterable<BoardItem> = selected) {
      tidyGroups();
      // Text keeps no scale: before laying out, which goes by the frames,
      // and after, which may scale them.
      for (const image of images) image.settle();
      beforeCommit();
      for (const image of images) image.settle();
      const next = capture();
      if (isSame(current, next)) return false;
      undoManager.stopCapturing();
      stepBefore = current;
      write(next);
      endStep(targets);
      return true;
    },
    // Folds the board's changes since the last commit into the last step,
    // so they undo together. Only right after that step's commit: an undo
    // or redo in between would fold into the wrong step. Drops the step if
    // the board ends up as it was before it, and then returns false: a run
    // of amends must end there, or the next would fold into the step below.
    amend() {
      if (!undoManager.undoStack.length) return false;
      tidyGroups();
      // Text keeps no scale: before laying out, which goes by the frames,
      // and after, which may scale them.
      for (const image of images) image.settle();
      beforeCommit();
      for (const image of images) image.settle();
      const next = capture();
      if (isSame(current, next)) return true;
      write(next);
      return !endStep();
    },
    undo: () => restore(false),
    redo: () => restore(true),
    // Whether `sync` has changes to apply.
    isStale: () => stale,
    sync: () => {
      sync();
      changed();
    },
    // Saves the images' playback settings that changed, not as undo steps.
    // Cheap when nothing changed, so it can run every frame.
    saveSettings() {
      const changes: [Y.Map<unknown>, string, unknown][] = [];
      // Still frames items moved off, as [asset id, position].
      const replaced: [string, number][] = [];
      for (const image of images) {
        if (!(image instanceof BoardImage)) continue;
        const before = saved.get(image.id);
        const map = items.get(image.id);
        // Not committed yet.
        if (!before || !map) continue;
        const settings = settingsOf(image);
        for (const key of SETTINGS_KEYS) {
          if (settings[key] !== before[key]) {
            changes.push([map, key, settings[key]]);
          }
        }
        if (settings.position !== before.position && before.position > 0) {
          replaced.push([image.asset.id, before.position]);
        }
        saved.set(image.id, settings);
      }
      if (!changes.length) return;
      doc.transact(() => {
        for (const [map, key, value] of changes) map.set(key, value);
      }, SETTINGS);
      for (const [assetId, position] of replaced) {
        onStillReplaced(assetId, position);
      }
    },
    // What the board's items use and undo or redo may bring back, as
    // `itemRefs`.
    refs: () => [...boardRefs(doc), ...removedRefs],
    // Stops listening to the doc. The images are left to the caller.
    destroy() {
      doc.off("afterTransaction", onTransaction);
      undoManager.destroy();
    },
  };
}

export type History = ReturnType<typeof createHistory>;
