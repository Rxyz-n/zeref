import { Application, Container, Graphics } from "pixi.js";
import type * as Y from "yjs";

// Shader code without `new Function`, so Pixi runs under the CSP (no
// 'unsafe-eval'; see vite.config.ts).
import "pixi.js/unsafe-eval";

import { isMediaType, isTextField } from "@/lib/dom";
import { AppError, isQuotaError } from "@/lib/error";
import { DEFAULT_GRID, type GridConfig } from "@/lib/grid";
import { matchesShortcut, SHORTCUTS } from "@/lib/shortcuts";
import { loadAsset } from "@/storage/assets";
import { boardDownscaleImages, itemRefs } from "@/storage/board-doc";
import { holdRefs } from "@/storage/cleanup";

import { arrangeItems } from "./arrange";
import { setupAutoPan } from "./auto-pan";
import { BoardImage } from "./board-image";
import type { BoardItem, ItemType } from "./board-item";
import {
  BoardText,
  TEXT_MAX_LENGTH,
  type TextAlign,
  type TextResize,
  type TextVerticalAlign,
} from "./board-text";
import { createCameraTween } from "./camera-tween";
import { setupCrop } from "./crop";
import { updateImages } from "./culling";
import { boundsOf, rectCorners, type Point } from "./geometry";
import { drawGrid, nextGridLine, snapBox, type GridSnap } from "./grid";
import { createGroupLayers } from "./group-layers";
import {
  ancestorsOf,
  boundsWithFrames,
  childrenOf,
  flatten,
  frameInset,
  groupsIn,
  imagesIn,
  itemsBox,
  layerOrder,
  NO_STYLE,
  reorderInParents,
  sameStyle,
  selectionUnits,
  sortByTree,
  type Group,
  type GroupLayout,
  type Groups,
  type GroupStyle,
} from "./groups";
import { createHistory } from "./history";
import { VARIANT_SIDE, type ImageAsset } from "./image-asset";
import { importAsset } from "./import-asset";
import { flipItems, matchHeights, type Block } from "./item-edits";
import { createItemTween, poseOf, type ItemPose } from "./item-tween";
import { setupLayoutGroups } from "./layout-group";
import { createLayouts } from "./layout-groups";
import { setupPanZoom } from "./pan-zoom";
import { hitTest, setupSelection } from "./selection";
import { loadFonts } from "./text-layout";
import { newText, saveTextAlignDefaults, setupTextTool } from "./text-tool";
import { renderThumbnail } from "./thumbnail";
import { setupTransform } from "./transform";
import {
  cameraOf,
  fitCamera,
  setCamera,
  ZOOM_STEP,
  zoomCamera,
  zoomOf,
  type Camera,
} from "./viewport";

export interface BoardCanvas {
  zoomIn(): void;
  zoomOut(): void;
  // Sets the zoom (1 = 100%), clamped to the allowed range.
  setZoom(zoom: number): void;
  // Zooms to 100% around the center of the screen, animated.
  zoomTo100(): void;
  // Fits every image on screen.
  fitToScreen(): void;
  // Fits the selected images on screen; does nothing with none selected.
  fitSelection(): void;
  // Adds the files as images stacked on `at` (client coordinates), or on the
  // center of the screen when omitted, a few files at a time. Each image
  // shows, dimmed and out of reach, as soon as it is ready, above the ones
  // before it; the batch joins the board as one undo step once every file
  // is done. Files that can't be decoded as images are skipped. Aborting
  // `signal`, or a full storage, stops the batch and keeps the images
  // already ready. Resolves to the number of images added. `onFileStart`
  // and `onFileDone` run when a file starts and finishes decoding, with its
  // index in `files`; a failed file may come with the reason. Files the
  // batch stopped while decoding get no `onFileDone`.
  addImages(
    files: File[],
    at?: { x: number; y: number },
    onFileStart?: (index: number) => void,
    onFileDone?: (index: number, ok: boolean, error?: AppError) => void,
    signal?: AbortSignal,
  ): Promise<number>;
  // Undo and redo the last item change. A crop in progress is applied
  // first, so undo reverts it as a whole.
  undo(): void;
  redo(): void;
  // Selects every item, or only the items of `type`, where "gif" is the
  // animated images; does nothing while cropping. Without `type`, when the
  // selected items are all in one group, selects every item in that group.
  selectAll(type?: ItemType | "gif"): void;
  // Selects exactly the items with `ids`, for the layers panel; a group's id
  // selects every image in it. Does nothing while cropping; returns whether
  // it selected.
  selectItems(ids: string[]): boolean;
  // Outlines the item or group with `id` as if hovered, or none with null,
  // for the hovered row in the layers panel.
  hoverItem(id: string | null): void;
  // Copy, paste, duplicate and delete, as by their keys. Each applies a crop
  // in progress first. Paste reads the system clipboard as Ctrl/⌘ V does,
  // which the browser may ask to allow first.
  // It centers them on `at` (client coordinates), or as the key does when
  // omitted.
  copy(): void;
  paste(at?: { x: number; y: number }): void;
  duplicate(): void;
  deleteSelected(): void;
  // Mirrors the selection left to right, or with `vertical` top to bottom,
  // as by its key. Applies a crop in progress first.
  flipSelection(vertical?: boolean): void;
  // Moves the selection above or below every other item in the same group,
  // as by its key. Applies a crop in progress first.
  bringToFront(): void;
  sendToBack(): void;
  // Moves the selection into the group `parentId` (null: the board's root),
  // at `index` among its other children (bottom first), keeping its own
  // order, as one undo step: a drag in the layers panel. A group selected
  // whole moves as one item. Does nothing when `parentId` is in the
  // selection. Applies a crop in progress first.
  moveSelection(parentId: string | null, index: number): void;
  // Renames the group with `id` as one undo step.
  renameGroup(id: string, name: string): void;
  // Changes the background and border of the group with `id` as one undo
  // step. With `merge`, a change right after another one of the same
  // fields of the group folds into its step: every change of a drag in a
  // color picker, or on a number field's icon, but its first.
  setGroupStyle(id: string, style: Partial<GroupStyle>, merge?: boolean): void;
  // Changes the letters' style of the text with `id`, as setGroupStyle.
  setTextStyle(id: string, style: Partial<TextStyle>, merge?: boolean): void;
  // Packs the selected items, or every item when none is selected, into
  // rows, animated, as by its key. `tight` leaves no gap between them.
  // Applies a crop in progress first.
  arrange(tight?: boolean): void;
  // Puts the selection in a new group, as by its key; does nothing with
  // none selected. Applies a crop in progress first.
  groupSelection(): void;
  // Ungroups the selected groups one level, as by its key; does nothing
  // with none selected. Applies a crop in progress first.
  ungroupSelection(): void;
  // Scales the selected images to the height of the selected item under
  // `at` (client coordinates), else to their median height, as by its key;
  // does nothing with fewer than 2 selected. Applies a crop in progress
  // first.
  matchHeight(at?: { x: number; y: number }): void;
  // Puts the selected images back as they were added, keeping their
  // centers (see BoardImage.reset), and takes the background, border and
  // padding off the groups selected whole and the groups in them. Applies a
  // crop in progress first.
  resetSelected(): void;
  // Lays the selection out in a layout group, as by its key; does nothing
  // with none selected, or a layout group alone. Applies a crop in progress
  // first.
  layoutSelection(): void;
  // Closes a layout group's gap input mode, setting the gap to `gap` when
  // given, as one undo step.
  closeGapInput(gap?: number): void;
  // Turns the text tool on or off, as by its key (see text-tool.ts).
  setTextTool(on: boolean): void;
  // Edits the one selected text, as Enter does.
  editText(): void;
  // Selects as a right-click does, before the context menu opens: an
  // unselected item under `at` (client coordinates) becomes the only
  // selection, a selected one keeps the selection, and empty space clears
  // it. Returns whether the menu is for the selection rather than the board.
  // Keeps the selection while cropping.
  selectAt(at: { x: number; y: number }): boolean;
  // Sets how the grid looks.
  setGrid(config: GridConfig): void;
  // Turns the selected images, or every image when none is selected, black
  // and white, or back to color when they all already are. Undoable. On an
  // empty board it only flips the state images added next take.
  toggleGrayscale(): void;
  // Mirrors the view left to right around the center of the screen. Only
  // the view changes; items keep their data.
  setFlipped(flipped: boolean): void;
  // Playback of the selected GIFs and videos: play or pause, pause on frame
  // `index` (from 0, GIFs only), go to `seconds` (videos only, playing or
  // not), step `delta` frames on (GIFs) or `delta` × 5 seconds (videos),
  // loop, speed, sound and volume (0 to 1; videos only). A volume of 0 turns
  // the sound off, any other on. Playback settings are not undo steps.
  setPlaying(playing: boolean): void;
  seekFrame(index: number): void;
  seekTime(seconds: number): void;
  stepFrame(delta: number): void;
  setLoop(loop: boolean): void;
  setSpeed(speed: number): void;
  setMuted(muted: boolean): void;
  setVolume(volume: number): void;
  // A small picture of the whole board for the home page; null with no
  // items. Reads the board at once, so it may be called right before
  // `destroy`.
  thumbnail(): Promise<Blob | null>;
  destroy(): void;
}

// The board to show: its Y.Doc, the assets of its items as loaded so far
// (shared with the canvas, which adds to it), and where it was last viewed.
export interface BoardSource {
  doc: Y.Doc;
  assets: Map<string, ImageAsset>;
  camera?: Camera;
}

export interface BoardCanvasEvents {
  // Fires only when the rounded zoom percent changes, so React doesn't
  // re-render on every frame.
  onZoomChange(zoom: number): void;
  // Fires after every commit, undo and redo.
  onHistoryChange(canUndo: boolean, canRedo: boolean): void;
  // Whether every image is black and white; with no images, the state
  // images added next take. Fires with `onHistoryChange` and on toggling
  // an empty board.
  onGrayscaleChange(all: boolean): void;
  // Number of items on the board. Fires with `onHistoryChange`.
  onItemCountChange(count: number): void;
  // Items and groups on the board as the layers panel lists them: depth
  // first, each parent's children top first, a group just before its
  // children. Fires with `onHistoryChange`.
  onItemsChange(items: LayerItem[]): void;
  // Ids of the selected images, and of what the selection holds as whole
  // items: images and groups (see `selectionIds`). Fires only when either
  // changes.
  onSelectionChange(ids: string[], units: string[]): void;
  // A layout group's gap input mode: the gap and the element to render the
  // input into, or null when it closes.
  onGapInputChange(
    input: { gap: number; axis: "x" | "y"; anchor: HTMLElement } | null,
  ): void;
  // Playback of the GIF or video for the playback bar, while it is the only
  // item selected (not while cropping); null otherwise.
  onPlaybackChange(playback: Playback | null): void;
  // The group selected whole, alone, for the group bar (not while
  // cropping); null otherwise. Fires when it or its style changes.
  onSelectedGroupChange(group: SelectedGroup | null): void;
  // The text selected alone, for the text bar (not while cropping); null
  // otherwise. Fires when it or its style changes.
  onSelectedTextChange(text: SelectedText | null): void;
  // Whether the text tool is on.
  onTextToolChange(on: boolean): void;
  // Image and video files pasted from the system clipboard, with the
  // pointer position (client coordinates) when it is over the board.
  onPasteFiles(files: File[], at?: { x: number; y: number }): void;
  // Where the view is, as unflipped. Fires when it moves.
  onCameraChange(camera: Camera): void;
  // An item was moved off the still frame at `position` of its asset, so
  // the frame's stored variants may be unused now.
  onStillReplaced(assetId: string, position: number): void;
}

// Playback of a GIF or a video, as the playback bar shows it.
export type Playback = {
  playing: boolean;
  loop: boolean;
  speed: number;
  // Element the canvas keeps over the item on screen, to render the bar
  // into.
  anchor: HTMLElement;
} & (
  | {
      kind: "animated";
      // Frame shown, from 0.
      frame: number;
      frameCount: number;
      // The animated image's file, to decode the frames' thumbnails from.
      source: Blob;
    }
  | {
      kind: "video";
      // Whether the sound is off, and how loud it is when on, 0 to 1.
      muted: boolean;
      volume: number;
      // Seconds played, and the length in seconds; null while unknown
      // (some recorded WebM).
      time: number;
      duration: number | null;
    }
);

// The group the group bar edits.
export interface SelectedGroup {
  id: string;
  style: GroupStyle;
  // Element the canvas keeps under the group on screen, to render the bar
  // into.
  anchor: HTMLElement;
}

// What the text bar edits of a text item.
export interface TextStyle {
  fontSize: number;
  color: string;
  // Null for none.
  background: string | null;
  align: TextAlign;
  verticalAlign: TextVerticalAlign;
  resize: TextResize;
}

// The text the text bar edits.
export interface SelectedText {
  id: string;
  style: TextStyle;
  // Element the canvas keeps above the text on screen, as SelectedGroup's.
  anchor: HTMLElement;
}

// One item or group as the layers panel lists it.
export interface LayerItem {
  id: string;
  type: ItemType | "group";
  // An animated image (GIF, animated WebP or APNG).
  animated: boolean;
  // Empty when the item has none.
  name: string;
  // Group it is in; null at the board's root.
  parentId: string | null;
  // A layout group (see layout-groups.ts).
  layout: boolean;
}

// Playback bar under a GIF, in screen px: from the GIF's bottom to the bar,
// clearing the size label (8 px gap, about 19 px tall) by 4 px; and the
// width of its element, which the bar sits centered in. It scales with the
// zoom, as the group bar does,
// within 0.7× to 1.5×: still usable zoomed out (at 0.5× it is about as small
// as the size label), not huge zoomed in.
const PLAYBACK_OFFSET = 32;
const PLAYBACK_WIDTH = 320;
const PLAYBACK_MIN_SCALE = 0.7;
const PLAYBACK_MAX_SCALE = 1.5;
// Group bar above a group's top-left, in screen px: from the group's top to
// the bar, as the size label is from the frame. It covers a corner of the
// rotate zone off the top-left corner; the rest still turns the group.
const GROUP_BAR_OFFSET = 8;

// Screen px between duplicates and their originals, when not snapping.
const DUPLICATE_OFFSET = 20;

// Files `addImages` decodes at once. Each holds a full-size bitmap while it
// decodes (a 6000 × 4000 photo is ~96 MB), so one at a time on phones.
const ADD_CONCURRENCY = matchMedia("(pointer: coarse)").matches
  ? 1
  : Math.min(
      4,
      Math.max(2, Math.floor((navigator.hardwareConcurrency || 4) / 2)),
    );
// Opacity of images still being added.
const PENDING_ALPHA = 0.5;

// Ms after an opacity digit within which a second one makes a two-digit
// percent.
const OPACITY_TYPING_MS = 500;

// Screen px the arrow keys move the selection, and with Shift, as in Figma.
// On screen, not on the board, so they feel the same at any zoom: boards of
// large photos are usually viewed far below 100%.
const NUDGE = 1;
const NUDGE_SHIFT = 10;
// Grid cells Shift + arrow moves the selection when snapping to the grid.
const NUDGE_SHIFT_CELLS = 4;

// Items last copied or cut, in z-order, as they were then. Off any board and
// never drawn; paste adds clones of them. Kept for the tab, so items paste
// into other boards too. Every item type copies by its own `clone()`.
let clipboard: BoardItem[] = [];
// The groups copied with them, as they were then: a pasted copy of each is
// a new group.
let clipboardGroups: Group[] = [];
// What the copy wrote to the system clipboard: the copied texts' letters.
// Paste takes the items while the system clipboard still holds it.
let clipboardText = "";
// Paste needs their assets and still frames, so cleanup keeps them.
holdRefs(() =>
  clipboard.flatMap((item) =>
    item instanceof BoardImage
      ? itemRefs(item.asset.id, item.stillPosition)
      : [],
  ),
);

// Mounts the Pixi renderer into `host`. Pixi lives outside the React tree;
// React only owns the host element.
export function mountBoardCanvas(
  host: HTMLElement,
  board: BoardSource,
  events: BoardCanvasEvents,
): BoardCanvas {
  const app = new Application();
  // Holds every board item; pan and zoom transform this container.
  const world = new Container();
  // Animated view moves (zoom 100%, fit all, fit selection); `renderFrame`
  // drives it.
  const cameraTween = createCameraTween(world);
  // Items sliding to where arrange put them; `renderFrame` drives it.
  const itemTween = createItemTween();
  const images: BoardItem[] = [];
  // The board's groups; an image's `parentId` names the one it is in.
  const groups: Groups = new Map();
  // Images added but not on the board yet, while their batch is in progress
  // (`addImages`). Drawn dimmed above the board, in `pendingLayer`, and out
  // of reach of every command until the batch ends.
  const pending: BoardImage[] = [];
  const pendingLayer = new Container({ alpha: PENDING_ALPHA });
  const selected = new Set<BoardItem>();
  // What the layers panel or a click last selected by id, and the images
  // that took.
  // A group with one image and that image select the same images, so the
  // ids tell which was meant, while the selection stays those images.
  let picked: { ids: string[]; images: Set<BoardItem> } | null = null;
  // What the selection holds as whole items, by id: the panel's pick while
  // it still matches, else each image, or its outermost group selected
  // whole. The pick stops matching too when its groups no longer hold
  // exactly the selected images, as after an undo.
  const selectionIds = (): ReadonlySet<string> => {
    if (
      picked &&
      picked.images.size === selected.size &&
      [...selected].every((image) => picked!.images.has(image))
    ) {
      const imageIds = new Set(images.map((image) => image.id));
      const covered = imagesIn(picked.ids, images, groups);
      if (
        picked.ids.every((id) => groups.has(id) || imageIds.has(id)) &&
        covered.length === selected.size &&
        covered.every((image) => selected.has(image))
      ) {
        return new Set(picked.ids);
      }
    }
    return selectionUnits(images, groups, selected);
  };
  // Whether the selection is one leaf of the layers tree (an image, GIF or
  // video; later text or a drawing), not a group, even of one.
  const isSingleLeaf = () => {
    const ids = selectionIds();
    return ids.size === 1 && !groups.has([...ids][0]);
  };
  // Group an item, by id, is in; null at the root.
  const parentOf = (id: string) =>
    groups.get(id)?.parentId ??
    images.find((image) => image.id === id)?.parentId ??
    null;
  // Group every selected item is directly in; null when they are at the
  // root or in different groups, or nothing is selected.
  const selectionParent = () => {
    const parents = new Set([...selectionIds()].map(parentOf));
    return parents.size === 1 ? [...parents][0] : null;
  };
  // Groups the selected items are directly in.
  const selectionParents = () => {
    const parents = [...selectionIds()].map(parentOf);
    return new Set(parents.filter((id) => id !== null));
  };
  // `ids` without those in a group that is among them.
  const outermost = (ids: Iterable<string>) => {
    const wanted = new Set(ids);
    return [...wanted].filter(
      (id) =>
        !ancestorsOf(parentOf(id), groups).some((group) => wanted.has(group)),
    );
  };
  // Images an item stands for, and whether to outline them as a box.
  const outlineOf = (id: string) => ({
    id,
    images: imagesIn([id], images, groups),
    box: groups.has(id),
  });
  // Animated images and videos playing or paused on a frame. They stop once
  // deselected, and on their own off screen.
  const playing = new Set<BoardImage>();
  // Last opacity digit, while a second one may still follow: when, on which
  // images and groups, and whether it added an undo step for the second to
  // fold into.
  let opacityDigit: {
    digit: number;
    time: number;
    targets: (BoardItem | Group)[];
    committed: boolean;
  } | null = null;
  // Whether the last undo step is a nudge, so a held arrow key's repeats
  // fold into it.
  let nudging = false;
  // Group and fields of the last merged style change, so the next one
  // folds into its undo step.
  let styleRun: string | null = null;
  // Editing layout groups on the board; set once Pixi is ready.
  let layoutUi: ReturnType<typeof setupLayoutGroups> | null = null;
  // Black and white as the toolbar shows it: whether every image is. An
  // empty board keeps the last state, and toggling flips it there. Images
  // added while it's on come in black and white. Not saved.
  let grayscale = false;
  const reportGrayscale = () => {
    if (images.length) grayscale = images.every((image) => image.grayscale);
    events.onGrayscaleChange(grayscale);
  };
  const reportItems = () => {
    const byId = new Map(images.map((image) => [image.id, image]));
    events.onItemsChange(
      layerOrder(images, groups).map((id) => {
        const image = byId.get(id);
        if (!image) {
          const group = groups.get(id)!;
          const { name, parentId } = group;
          return {
            id,
            type: "group",
            animated: false,
            name,
            parentId,
            layout: group.layout !== null,
          };
        }
        return {
          id,
          type: image.type,
          animated:
            image instanceof BoardImage && image.asset.kind === "animated",
          // Text without a name of its own goes by its first line.
          name:
            image.name ||
            (image instanceof BoardText
              ? image.text.split("\n")[0].trim()
              : ""),
          parentId: image.parentId,
          layout: false,
        };
      }),
    );
  };
  const { assets } = board;
  // Assets being loaded for items of the doc, and those missing from
  // storage.
  const loadingAssets = new Set<string>();
  const missingAssets = new Set<string>();
  // Whether an asset an item waited for has loaded or turned out missing,
  // for `sync` to show it.
  let assetSettled = false;
  // The asset with `assetId`, or whether it is loading or missing from
  // storage (see createHistory).
  const assetOf = (assetId: string): ImageAsset | "loading" | "missing" => {
    const asset = assets.get(assetId);
    if (asset) return asset;
    if (missingAssets.has(assetId)) return "missing";
    if (!loadingAssets.has(assetId)) {
      loadingAssets.add(assetId);
      void loadAsset(assetId).then((loaded) => {
        if (disposed) return;
        loadingAssets.delete(assetId);
        if (loaded) assets.set(assetId, loaded);
        else missingAssets.add(assetId);
        assetSettled = true;
        requestRender();
      });
    }
    return "loading";
  };
  // Keeps `asset` for the board's items. One that was missing shows on the
  // items waiting for it at the next sync.
  const addAsset = (asset: ImageAsset) => {
    assets.set(asset.id, asset);
    if (missingAssets.delete(asset.id)) {
      assetSettled = true;
      requestRender();
    }
  };
  // Keeps the layout groups' children in rows on every commit.
  const layouts = createLayouts(images, groups);
  // Images a commit laid out again, and where they were, to slide them
  // from on the next frame: after the command that committed has started
  // its own slides, which win.
  const relaidOut = new Map<BoardItem, ItemPose>();
  const history = createHistory(
    world,
    images,
    groups,
    selected,
    board.doc,
    assetOf,
    (canUndo, canRedo) => {
      // Any other change ends the two-digit typing, the held nudge and the
      // runs of gap and style changes.
      opacityDigit = null;
      nudging = false;
      styleRun = null;
      layoutUi?.endRun();
      for (const [image, pose] of layouts.takeMoves()) {
        if (!relaidOut.has(image)) relaidOut.set(image, pose);
      }
      layouts.remember();
      events.onHistoryChange(canUndo, canRedo);
      // Every change to images is a commit, undo, redo or sync, so this
      // catches them all.
      reportGrayscale();
      events.onItemCountChange(images.length);
      reportItems();
    },
    () => requestRender(),
    (assetId, position) => events.onStillReplaced(assetId, position),
    () => layouts.relayout(),
    // From where the groups are after undo or redo: `relayout` would take
    // what the step changed for a move or scale of the group.
    () => {
      layouts.remember();
      layouts.relayout();
    },
  );
  // Undo and redo may bring back items taken off, so cleanup keeps theirs.
  const releaseRefs = holdRefs(() => history.refs());
  // The doc doesn't have the images being added yet.
  const releasePendingRefs = holdRefs(() =>
    pending.map((image) => image.asset.id),
  );
  const commit = () => history.commit();
  let grid = DEFAULT_GRID;
  const gridSnap: GridSnap = () => (grid.snap ? grid.size : 0);
  // Removes every DOM listener added for this mount.
  const listeners = new AbortController();
  let ready = false;
  let disposed = false;
  // Applies a crop in progress; set once Pixi is ready.
  let applyCrop = () => {};
  // Finds the hovered image again; set once Pixi is ready.
  let updateHover = () => {};
  // Selects every item, or only the items of `type`; set once Pixi is ready.
  let selectAll = (_type?: ItemType | "gif") => {};
  // Select and outline an item from the layers panel; set once Pixi is ready.
  let selectItems = (_ids: string[]) => false;
  let hoverItem = (_id: string | null) => {};
  // Edit commands of the selection; set once Pixi is ready.
  let edit = {
    copy: () => {},
    paste: (_at?: Point) => {},
    duplicate: () => {},
    remove: () => {},
    flip: (_vertical: boolean) => {},
    reorder: (_toFront: boolean) => {},
    move: (_parentId: string | null, _index: number) => {},
    group: () => {},
    ungroup: () => {},
    rename: (_id: string, _name: string) => {},
    style: (_id: string, _style: Partial<GroupStyle>, _merge: boolean) => {},
    textStyle: (_id: string, _style: Partial<TextStyle>, _merge: boolean) => {},
    arrange: (_tight: boolean) => {},
    matchHeight: (_at?: Point) => {},
    layout: () => {},
    reset: () => {},
  };
  // Selects as a right-click does; set once Pixi is ready.
  let selectAt = (_at: Point) => false;
  // The text tool; set once Pixi is ready.
  let textTool: ReturnType<typeof setupTextTool> | null = null;
  // Undo and redo wait while a pointer is pressed: the drag in progress
  // would write over them.
  let pressed = false;
  for (const type of ["pointerdown", "pointerup", "pointercancel"]) {
    window.addEventListener(
      type,
      (e) => (pressed = (e as PointerEvent).buttons !== 0),
      { capture: true, signal: listeners.signal },
    );
  }
  // Resolves once no pointer is pressed, or the canvas is gone.
  const whenReleased = () =>
    new Promise<void>((resolve) => {
      if (!pressed) return resolve();
      const done = new AbortController();
      const check = () => {
        if (pressed && !disposed) return;
        done.abort();
        resolve();
      };
      for (const type of ["pointerup", "pointercancel"]) {
        window.addEventListener(type, check, { signal: done.signal });
      }
      listeners.signal.addEventListener("abort", check, {
        signal: done.signal,
      });
    });
  // Last pointer position over the board, in client coordinates; paste
  // centers the items there. Null once the pointer leaves.
  let pointer: { x: number; y: number } | null = null;
  host.addEventListener(
    "pointermove",
    (e) => (pointer = { x: e.clientX, y: e.clientY }),
    { signal: listeners.signal },
  );
  host.addEventListener("pointerleave", () => (pointer = null), {
    signal: listeners.signal,
  });
  // Direct pan and zoom (drag, wheel, pinch) take the view over from a
  // camera move in progress. Keys don't: the zoom keys animate too, and
  // retarget the move instead.
  for (const type of ["pointerdown", "wheel"]) {
    window.addEventListener(type, cameraTween.stop, {
      capture: true,
      signal: listeners.signal,
    });
  }
  // Arranged or resized items land at once on any input, before it acts on
  // them: a commit would record them halfway.
  for (const type of ["pointerdown", "keydown"]) {
    window.addEventListener(type, itemTween.finish, {
      capture: true,
      signal: listeners.signal,
    });
  }
  // Renders on demand instead of every frame. Rendering nonstop keeps
  // Chrome's frame pipeline busy: once a main-thread stall (e.g. while images
  // load) drops it into its high-latency mode, it never gets the idle gap it
  // needs to recover, and drags trail the pointer by a frame.
  let renderFrame: (() => void) | null = null;
  let frameId = 0;
  const requestRender = () => {
    if (!renderFrame || frameId) return;
    frameId = requestAnimationFrame(() => {
      frameId = 0;
      renderFrame?.();
    });
  };

  const selectedAnimated = () =>
    [...selected].filter(
      (image) => image instanceof BoardImage && image.asset.kind === "animated",
    ) as BoardImage[];
  // Animated images and videos. For now a video larger than the GPU's
  // texture limit only shows its still frame: it couldn't be uploaded.
  const isPlayable = (image: BoardItem): image is BoardImage =>
    image instanceof BoardImage &&
    !image.isPending &&
    (image.asset.kind === "animated" ||
      (image.asset.kind === "video" &&
        Math.max(image.asset.width, image.asset.height) <=
          getMaxTextureSide(app)));
  const selectedPlayable = () => [...selected].filter(isPlayable);
  const setPlaying = (play: boolean) => {
    for (const image of selectedPlayable()) {
      if (play) {
        image.play(requestRender);
        playing.add(image);
      } else image.pause();
    }
    // Shows the badge, and the bar's state.
    requestRender();
  };
  // Playing videos apply it on their next frame.
  const setMuted = (muted: boolean) => {
    for (const image of selected) {
      if (!(image instanceof BoardImage) || image.asset.kind !== "video") {
        continue;
      }
      image.muted = muted;
      // Turned down to nothing: turning the sound on must be heard.
      if (!muted && image.volume === 0) image.volume = 1;
    }
    requestRender();
  };
  const stepFrame = (delta: number) => {
    for (const image of selectedPlayable()) {
      image.step(delta, requestRender);
      playing.add(image);
    }
    requestRender();
  };
  // The element of the playback bar and the group bar; `reportBars` places
  // it under the GIF or video, or above the group's top-left.
  // Pointer events pass through but on the bar itself.
  const barAnchor = document.createElement("div");
  barAnchor.hidden = true;
  barAnchor.className = "pointer-events-none fixed z-30";
  document.body.append(barAnchor);
  listeners.signal.addEventListener("abort", () => barAnchor.remove());
  // The wheel zooms the board over the bar too, as over the GIF under it.
  barAnchor.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      host.dispatchEvent(new WheelEvent(e.type, e));
    },
    { passive: false, signal: listeners.signal },
  );

  void app
    .init({
      resizeTo: host,
      // Rendered by `requestRender`, not the ticker.
      autoStart: false,
      // The host's zinc-900 background shows through.
      backgroundAlpha: 0,
      antialias: true,
      resolution: window.devicePixelRatio,
      autoDensity: true,
    })
    .then(() => {
      // Unmounted while init was pending (e.g. StrictMode double mount).
      if (disposed) {
        app.destroy(true, { children: true });
        return;
      }
      ready = true;
      app.canvas.classList.add("block");
      // Text laid out with a fallback font lays out again.
      document.fonts.addEventListener("loadingdone", requestRender, {
        signal: listeners.signal,
      });
      // Selection, marquee and transform frame, drawn in screen space above
      // the board.
      const overlay = new Graphics();
      // Grid lines, drawn in screen space under the board.
      const gridLines = new Graphics();
      app.stage.addChild(gridLines, world, pendingLayer, overlay);
      host.appendChild(app.canvas);
      const groupLayers = createGroupLayers(world);
      // Order matters: each stops the pointer events it handles, so the
      // ones registered later don't. Pan, then crop, then handles, then
      // selection.
      const panZoom = setupPanZoom(host, world, listeners.signal);
      // Shared by the drags of transform and selection.
      const autoPan = setupAutoPan(
        host,
        world,
        requestRender,
        listeners.signal,
      );
      // Item a click on the image picks: the child it is in of the
      // innermost `context` group it is in, else its outermost group, or
      // itself at the root.
      const itemAt = (image: BoardItem, context: ReadonlySet<string>) => {
        const path = [image.id, ...ancestorsOf(image.parentId, groups)];
        const at = path.findIndex((id, i) => i > 0 && context.has(id));
        return at > 0 ? path[at - 1] : path.at(-1)!;
      };
      // Selected item the selected image is in: itself, or a group it is in.
      const selectedItemOf = (image: BoardItem) => {
        const ids = selectionIds();
        return (
          [image.id, ...ancestorsOf(image.parentId, groups)].find((id) =>
            ids.has(id),
          ) ?? image.id
        );
      };
      // Whether the item is directly in a layout group, which keeps it in
      // its rows: dragging or nudging the selection leaves it in place.
      const isLaidOut = (id: string) => {
        const parent = parentOf(id);
        return parent !== null && !!groups.get(parent)?.layout;
      };
      // Before crop, transform and selection, and before the keys below:
      // it takes the presses on gaps, the frame's sides and children it
      // moves in their rows, and the arrow keys for those.
      layoutUi = setupLayoutGroups(
        host,
        world,
        images,
        groups,
        selected,
        overlay,
        layouts,
        itemTween,
        autoPan,
        {
          selectedItems: selectionIds,
          parentOf,
          itemAt: (image) => itemAt(image, selectionParents()),
          selectedItemOf,
          select: (ids) => selectItems(outermost(ids)),
        },
        history,
        (point) => pending.some((image) => image.contains(point.x, point.y)),
        (point) => transform.isOverHandle(point),
        () => crop.isCropping(),
        () => pressed,
        panZoom.isSpaceDown,
        (input) => {
          events.onGapInputChange(input);
          requestRender();
        },
        listeners.signal,
      );
      // A double-click right after another at the same spot counts as
      // clicks 3 and 4, where browsers fire no dblclick (or not alike), so
      // it would neither enter a group nor crop. On the board every even
      // click is a double-click, in place of the browser's.
      host.addEventListener(
        "dblclick",
        (e) => {
          if (e.isTrusted) e.stopImmediatePropagation();
        },
        { capture: true, signal: listeners.signal },
      );
      host.addEventListener(
        "click",
        (e) => {
          if (e.detail > 0 && e.detail % 2 === 0) {
            host.dispatchEvent(new MouseEvent("dblclick", e));
          }
        },
        { signal: listeners.signal },
      );
      // Double-click in a selected group goes one level in, as in Figma:
      // its child under the pointer, an image or a group, is selected. On
      // a selected image it is crop's. Before crop, which takes an image
      // selected on its own, so a group of one image is entered, not
      // cropped.
      host.addEventListener(
        "dblclick",
        (e) => {
          if (crop.isCropping()) return;
          const rect = host.getBoundingClientRect();
          const point = {
            x: (e.clientX - rect.left - world.x) / world.scale.x,
            y: (e.clientY - rect.top - world.y) / world.scale.y,
          };
          if (pending.some((image) => image.contains(point.x, point.y))) {
            return;
          }
          const hit = hitTest(images, point);
          if (!hit) return;
          const units = selectionIds();
          const path = [hit.id, ...ancestorsOf(hit.parentId, groups)];
          const at = path.findIndex((id) => units.has(id));
          if (at <= 0) return;
          e.stopImmediatePropagation();
          selectItems([path[at - 1]]);
        },
        { signal: listeners.signal },
      );
      const crop = setupCrop(
        host,
        world,
        images,
        groups,
        selected,
        overlay,
        commit,
        gridSnap,
        listeners.signal,
      );
      const transform = setupTransform(
        host,
        world,
        images,
        groups,
        selected,
        overlay,
        commit,
        autoPan,
        gridSnap,
        isSingleLeaf,
        () => itemsBox(selectionIds(), images, groups),
        // A layout group selected whole, alone or with other items, or in a
        // selected group.
        () => groupsIn(selectionIds(), groups).some((group) => group.layout),
        listeners.signal,
      );
      const selection = setupSelection(
        host,
        world,
        images,
        groups,
        selected,
        overlay,
        commit,
        autoPan,
        gridSnap,
        panZoom.isSpaceDown,
        transform.isOverHandle,
        (point) => pending.some((image) => image.contains(point.x, point.y)),
        // Alt + drag: copies in place of the selection, left to the drag's
        // commit as one undo step with the move.
        () => {
          placeClones(
            images.filter((image) => selected.has(image)),
            groupsIn(selectionIds(), groups),
            { x: 0, y: 0 },
          );
        },
        {
          context: selectionParents,
          itemAt,
          selectedItemOf,
          selectedItems: selectionIds,
          isSingleLeaf,
          isLaidOut,
          select: (ids) => {
            selectItems(outermost(ids));
          },
          outlineOf,
        },
        () => (picked = null),
        listeners.signal,
      );
      textTool = setupTextTool(
        host,
        world,
        images,
        selected,
        overlay,
        gridSnap,
        {
          select: (item) => selectItems([item.id]),
          isSingleLeaf,
          isBusy: () => crop.isCropping(),
          isSpaceDown: panZoom.isSpaceDown,
          edgeAt: transform.edgeAt,
          commit: () => history.commit(),
          add: (item) => {
            images.push(item);
            world.addChild(item.view);
          },
          remove: (item) => {
            images.splice(images.indexOf(item), 1);
            world.removeChild(item.view);
            selected.delete(item);
            updateHover();
          },
          requestRender: () => requestRender(),
          onToolChange: (on) => events.onTextToolChange(on),
        },
        listeners.signal,
      );
      updateHover = selection.updateHover;
      selectAt = (at) => {
        if (crop.isCropping()) return selected.size > 0;
        const hit = selection.selectAt(at);
        requestRender();
        return hit;
      };
      applyCrop = () => {
        if (crop.isCropping()) crop.exit();
        textTool!.finish();
      };
      selectAll = (type) => {
        if (crop.isCropping()) return;
        // In a group, like Figma: selects every item in the group the
        // selected items are in.
        const parent = type ? null : selectionParent();
        if (parent !== null) {
          selectItems(childrenOf(images, groups).get(parent)!);
          return;
        }
        selected.clear();
        picked = null;
        for (const image of images) {
          if (
            !type ||
            (type === "gif"
              ? image instanceof BoardImage && image.asset.kind === "animated"
              : image.type === type)
          ) {
            selected.add(image);
          }
        }
        updateHover();
        requestRender();
      };
      selectItems = (ids) => {
        if (crop.isCropping()) return false;
        selected.clear();
        for (const image of imagesIn(ids, images, groups)) selected.add(image);
        picked = { ids, images: new Set(selected) };
        updateHover();
        requestRender();
        return true;
      };
      hoverItem = (id) => {
        selection.setPanelHover(id === null ? null : outlineOf(id));
        requestRender();
      };
      // Whether the board's shortcuts wait: cropping, or editing text. Keys
      // reach the board mid-edit only when the text's field has lost focus,
      // and would act on the item being edited.
      const keysBusy = () => crop.isCropping() || textTool!.isEditing();
      window.addEventListener(
        "keydown",
        (e) => {
          // Zoom keys override the browser's page zoom. Select all
          // takes every item, or every item of the group the selection is
          // in; undo and redo use the board history.
          const isUndo = matchesShortcut(e, SHORTCUTS.undo);
          if (isUndo || matchesShortcut(e, SHORTCUTS.redo)) {
            // Text fields keep their own undo.
            if (isTextField(e.target) || textTool!.isEditing()) return;
            e.preventDefault();
            if (isUndo) undo();
            else redo();
            return;
          }
          if (matchesShortcut(e, SHORTCUTS.zoomIn)) {
            e.preventDefault();
            zoomCenter((zoom) => zoom * ZOOM_STEP);
          } else if (matchesShortcut(e, SHORTCUTS.zoomOut)) {
            e.preventDefault();
            zoomCenter((zoom) => zoom / ZOOM_STEP);
          } else if (matchesShortcut(e, SHORTCUTS.selectAll)) {
            // Text fields keep their own select all.
            if (isTextField(e.target)) return;
            // Stop the browser from selecting the page's text.
            e.preventDefault();
            selectAll();
          }
        },
        { signal: listeners.signal },
      );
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
      window.addEventListener(
        "keydown",
        (e) => {
          if (!matchesShortcut(e, SHORTCUTS.delete)) return;
          if (isTextField(e.target) || keysBusy()) return;
          if (!selected.size || e.repeat) return;
          e.preventDefault();
          removeSelected();
        },
        { signal: listeners.signal },
      );
      window.addEventListener(
        "keydown",
        (e) => {
          if (!matchesShortcut(e, SHORTCUTS.opacity)) return;
          if (isTextField(e.target) || keysBusy()) return;
          // Held keys would read as typing the digit twice.
          if (!selected.size || e.repeat) return;
          e.preventDefault();
          // A drag in progress would commit over it, like undo.
          if (pressed) return;
          const digit = Number(e.code.at(-1));
          // As in Figma, a group selected whole takes the opacity itself.
          const byId = new Map(images.map((image) => [image.id, image]));
          const targets: (BoardItem | Group)[] = [...selectionIds()].map(
            (id) => groups.get(id) ?? byId.get(id)!,
          );
          const current = new Set(targets);
          const last = opacityDigit;
          // A second digit soon after, on the same items, makes a
          // two-digit percent: 1 then 1 is 11%, 0 then 0 is 0%.
          const typed =
            last !== null &&
            e.timeStamp - last.time < OPACITY_TYPING_MS &&
            last.targets.length === targets.length &&
            last.targets.every((target) => current.has(target));
          const opacity = typed
            ? (last.digit * 10 + digit) / 100
            : digit === 0
              ? 1
              : digit / 10;
          const setOpacity = () => {
            for (const target of targets) target.opacity = opacity;
          };
          setOpacity();
          if (typed) {
            // Both digits undo as one step.
            if (last.committed) history.amend();
            else history.commit();
            opacityDigit = null;
          } else {
            const committed = history.commit();
            opacityDigit = { digit, time: e.timeStamp, targets, committed };
          }
        },
        { signal: listeners.signal },
      );
      window.addEventListener(
        "keydown",
        (e) => {
          const vertical = matchesShortcut(e, SHORTCUTS.flipSelectionVertical);
          if (!vertical && !matchesShortcut(e, SHORTCUTS.flipSelection)) return;
          if (isTextField(e.target) || keysBusy()) return;
          // Held keys would flip back and forth.
          if (!selected.size || e.repeat) return;
          e.preventDefault();
          // A drag in progress would commit over it, like undo.
          if (pressed) return;
          flipSelected(vertical);
        },
        { signal: listeners.signal },
      );
      const flipSelected = (vertical: boolean) => {
        flipItems([...selected], images, groups, vertical);
        history.commit();
      };
      window.addEventListener(
        "keydown",
        (e) => {
          if (!matchesShortcut(e, SHORTCUTS.nudge)) return;
          // Menus, selects and text fields move their own focus or caret. A
          // layout group takes the plain arrow keys for a child it moves in
          // its rows.
          if (e.defaultPrevented || isTextField(e.target)) return;
          if (keysBusy() || !selected.size) return;
          e.preventDefault();
          // A drag in progress would commit over it, like undo.
          if (pressed) return;
          // As a drag: not the items in layout groups. None left, it moves
          // nothing.
          const ids = [...selectionIds()].filter((id) => !isLaidOut(id));
          if (!ids.length) return;
          const moving = [...selected].filter(
            (image) => !isLaidOut(selectedItemOf(image)),
          );
          // Left stays left on screen when the view is flipped.
          const dirX =
            (e.code === "ArrowLeft" ? -1 : e.code === "ArrowRight" ? 1 : 0) *
            Math.sign(world.scale.x);
          const dirY =
            e.code === "ArrowUp" ? -1 : e.code === "ArrowDown" ? 1 : 0;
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
            if (e.shiftKey) {
              const extra = (NUDGE_SHIFT_CELLS - 1) * grid.size;
              dx += dirX * extra;
              dy += dirY * extra;
            }
          } else {
            const step = (e.shiftKey ? NUDGE_SHIFT : NUDGE) / zoomOf(world);
            dx = dirX * step;
            dy = dirY * step;
          }
          for (const image of moving) {
            image.x += dx;
            image.y += dy;
          }
          updateHover();
          // A held key moves as one undo step.
          if (e.repeat && nudging) history.amend();
          else history.commit();
          nudging = true;
        },
        { signal: listeners.signal },
      );
      window.addEventListener(
        "keydown",
        (e) => {
          const toFront = matchesShortcut(e, SHORTCUTS.bringToFront);
          if (!toFront && !matchesShortcut(e, SHORTCUTS.sendToBack)) return;
          if (isTextField(e.target) || keysBusy()) return;
          if (!selected.size) return;
          e.preventDefault();
          // A drag in progress would commit over it, like undo.
          if (pressed) return;
          reorderSelected(toFront);
        },
        { signal: listeners.signal },
      );
      window.addEventListener(
        "keydown",
        (e) => {
          const forward = matchesShortcut(e, SHORTCUTS.bringForward);
          if (!forward && !matchesShortcut(e, SHORTCUTS.sendBackward)) return;
          if (isTextField(e.target) || keysBusy()) return;
          if (!selected.size) return;
          // Also stops the browser's back and forward on macOS (⌘ [ and ⌘ ]).
          e.preventDefault();
          // A drag in progress would commit over it, like undo.
          if (pressed) return;
          stepSelected(forward);
        },
        { signal: listeners.signal },
      );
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
          reorderInParents(
            images,
            groups,
            selectionIds(),
            (ids, isSelected) => {
              // Walks from the side the items move toward, so each swap
              // carries the unselected item along past the whole block.
              const order = forward ? [...ids].reverse() : [...ids];
              for (let i = 1; i < order.length; i++) {
                if (!isSelected(order[i]) || isSelected(order[i - 1])) continue;
                [order[i - 1], order[i]] = [order[i], order[i - 1]];
              }
              return forward ? order.reverse() : order;
            },
          ),
        );
      };
      // As in Figma: moves the selection above or below every other item of
      // its group, keeping its own order.
      const reorderSelected = (toFront: boolean) => {
        commitOrder(
          reorderInParents(
            images,
            groups,
            selectionIds(),
            (ids, isSelected) => {
              const moved = ids.filter(isSelected);
              const rest = ids.filter((id) => !isSelected(id));
              return toFront ? [...rest, ...moved] : [...moved, ...rest];
            },
          ),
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
        picked = { ids: [group.id], images: new Set(selected) };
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
        if (/^Layout group \d+$/.test(own.name))
          own.name = nextGroupName(false);
        commitOrder(images);
      };
      window.addEventListener(
        "keydown",
        (e) => {
          if (!matchesShortcut(e, SHORTCUTS.group)) return;
          if (isTextField(e.target)) return;
          // Even with nothing to group: the browser would find in the page.
          e.preventDefault();
          // A drag in progress would commit over it, like undo.
          if (keysBusy() || pressed || e.repeat) return;
          if (selected.size) groupSelected();
        },
        { signal: listeners.signal },
      );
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
        picked = { ids, images: new Set(selected) };
        updateHover();
        history.commit();
      };
      window.addEventListener(
        "keydown",
        (e) => {
          if (!matchesShortcut(e, SHORTCUTS.ungroup)) return;
          if (isTextField(e.target)) return;
          // Even with nothing to ungroup: the browser would find the
          // previous match.
          e.preventDefault();
          // A drag in progress would commit over it, like undo.
          if (keysBusy() || pressed || e.repeat) return;
          ungroupSelected();
        },
        { signal: listeners.signal },
      );
      // As in Figma: Enter selects the children of each selected group in
      // its place; Shift Enter selects the group each selected item is
      // in. Other selected items stay selected.
      window.addEventListener(
        "keydown",
        (e) => {
          const toParent = matchesShortcut(e, SHORTCUTS.selectParent);
          if (!toParent && !matchesShortcut(e, SHORTCUTS.selectChildren)) {
            return;
          }
          // Not an Enter a menu took.
          if (e.defaultPrevented || isTextField(e.target)) return;
          if (keysBusy() || pressed) return;
          const units = [...selectionIds()];
          if (toParent) {
            if (units.every((id) => parentOf(id) === null)) return;
            selectItems(outermost(units.map((id) => parentOf(id) ?? id)));
          } else {
            if (!units.some((id) => groups.has(id))) return;
            const children = childrenOf(images, groups);
            selectItems(
              units.flatMap((id) =>
                groups.has(id) ? (children.get(id) ?? []) : [id],
              ),
            );
          }
          e.preventDefault();
        },
        { signal: listeners.signal },
      );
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
      window.addEventListener(
        "keydown",
        (e) => {
          const tight = matchesShortcut(e, SHORTCUTS.arrangeTight);
          if (!tight && !matchesShortcut(e, SHORTCUTS.arrange)) return;
          if (isTextField(e.target)) return;
          // Even with nothing to arrange: the browser would print the page.
          e.preventDefault();
          // A drag in progress would commit over it, like undo.
          if (keysBusy() || pressed || e.repeat) return;
          arrangeSelected(tight);
        },
        { signal: listeners.signal },
      );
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
      window.addEventListener(
        "keydown",
        (e) => {
          if (!matchesShortcut(e, SHORTCUTS.layoutGroup)) return;
          if (isTextField(e.target)) return;
          e.preventDefault();
          // A drag in progress would commit over it, like undo.
          if (keysBusy() || pressed || e.repeat) return;
          layoutSelected();
        },
        { signal: listeners.signal },
      );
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
        const ids = own
          ? (childrenOf(images, groups).get(own.id) ?? [])
          : units;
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
          picked = { ids: [id], images: new Set(selected) };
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
            x:
              app.screen.width / 2 -
              ((box.left + box.right) / 2) * world.scale.x,
            y:
              app.screen.height / 2 -
              ((box.top + box.bottom) / 2) * world.scale.y,
          });
        }
      };
      window.addEventListener(
        "keydown",
        (e) => {
          if (!matchesShortcut(e, SHORTCUTS.matchHeight)) return;
          if (isTextField(e.target) || keysBusy()) return;
          e.preventDefault();
          // A drag in progress would commit over it, like undo.
          if (pressed || e.repeat) return;
          matchHeightSelected(pointer);
        },
        { signal: listeners.signal },
      );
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
          const index = hit
            ? blocks.findIndex((b) => b.images.includes(hit))
            : -1;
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
      window.addEventListener(
        "keydown",
        (e) => {
          if (!matchesShortcut(e, SHORTCUTS.togglePlayback)) return;
          if (isTextField(e.target) || keysBusy() || e.repeat) return;
          const targets = selectedPlayable();
          if (!targets.length) return;
          e.preventDefault();
          // Plays them all unless all are playing, like grayscale.
          setPlaying(targets.some((image) => !image.isPlaying));
        },
        { signal: listeners.signal },
      );
      window.addEventListener(
        "keydown",
        (e) => {
          if (!matchesShortcut(e, SHORTCUTS.toggleMute)) return;
          if (isTextField(e.target) || keysBusy() || e.repeat) return;
          const targets = [...selected].filter(
            (image) =>
              image instanceof BoardImage && image.asset.kind === "video",
          ) as BoardImage[];
          if (!targets.length) return;
          e.preventDefault();
          // Turns the sound on for all unless all have it, like grayscale.
          setMuted(targets.every((image) => !image.muted));
        },
        { signal: listeners.signal },
      );
      window.addEventListener(
        "keydown",
        (e) => {
          const delta = matchesShortcut(e, SHORTCUTS.previousFrame)
            ? -1
            : matchesShortcut(e, SHORTCUTS.nextFrame)
              ? 1
              : 0;
          if (!delta || isTextField(e.target) || keysBusy()) return;
          if (!selectedPlayable().length) return;
          e.preventDefault();
          // Held down, it keeps stepping.
          stepFrame(delta);
        },
        { signal: listeners.signal },
      );
      // Replaces the clipboard with copies of the selection, in z-order.
      const copySelected = () => {
        for (const item of clipboard) item.destroy();
        clipboard = images
          .filter((image) => selected.has(image))
          .map((image) => image.clone());
        clipboardGroups = groupsIn(selectionIds(), groups).map((group) => ({
          ...group,
          layout: group.layout && { ...group.layout },
        }));
        // The texts' letters, in z-order, for other apps; empty without
        // text. Either way it replaces media or text copied earlier in
        // another app, which would win over these items at paste.
        clipboardText = clipboard
          .filter((item) => item instanceof BoardText)
          .map((item) => item.text)
          .join("\n\n");
        navigator.clipboard?.writeText(clipboardText).catch(() => {});
      };
      // Adds clones of `items` moved by `shift` and selects them. Each of
      // `itemGroups`, the groups the items are in that are copied with
      // them, becomes a new group. As in Figma, the clones go where
      // `target` says: in its parent, just below the image `below`, else
      // just above the image `above`, or on top when null. Without it, each
      // clone goes just above its original on the board, in the same group;
      // in a layout group, just below it, so after it in the rows. Returns
      // the clones, not yet committed.
      const placeClones = (
        items: BoardItem[],
        itemGroups: Group[],
        shift: Point,
        target?: {
          parentId: string | null;
          above: BoardItem | null;
          below?: BoardItem;
        },
      ) => {
        const newIds = new Map(
          itemGroups.map((group) => [group.id, crypto.randomUUID()]),
        );
        // Where a clone goes, for its original's parent.
        const cloneParent = (id: string | null) =>
          (id !== null && newIds.get(id)) || (target ? target.parentId : id);
        for (const {
          id,
          parentId,
          name,
          opacity,
          layout,
          style,
        } of itemGroups) {
          const newId = newIds.get(id)!;
          groups.set(newId, {
            id: newId,
            parentId: cloneParent(parentId),
            name,
            opacity,
            layout: layout && { ...layout },
            style,
          });
        }
        const added = items.map((item) => item.clone());
        selected.clear();
        for (const item of added) {
          item.parentId = cloneParent(item.parentId);
          // Copied from another board: undo may need it here.
          if (item instanceof BoardImage && !item.isPending) {
            addAsset(item.asset);
          }
          item.x += shift.x;
          item.y += shift.y;
          // Shows `micro` first while the variant for the zoom loads.
          void item.init();
          // A pending one's isn't the asset: this board has it, or loads
          // it and shows it at the sync after. After `init`, which would
          // draw a badge `setAsset` makes twice.
          if (item instanceof BoardImage && item.isPending) {
            const asset = assetOf(item.asset.id);
            if (typeof asset !== "string") void item.setAsset(asset);
            else item.missing = asset === "missing";
          }
          selected.add(item);
        }
        let order: BoardItem[];
        if (target) {
          const at = target.below
            ? images.indexOf(target.below)
            : target.above
              ? images.indexOf(target.above) + 1
              : images.length;
          order = images.toSpliced(at, 0, ...added);
        } else {
          const cloneOf = new Map(items.map((item, i) => [item, added[i]]));
          // Whether the copied item the image is in, or the image itself,
          // is a child of a layout group.
          const inLayout = (image: BoardItem) => {
            let parent = image.parentId;
            while (parent !== null && newIds.has(parent)) {
              parent = groups.get(parent)!.parentId;
            }
            return parent !== null && !!groups.get(parent)!.layout;
          };
          order = images.flatMap((image) => {
            const clone = cloneOf.get(image);
            if (!clone) return [image];
            return inLayout(image) ? [clone, image] : [image, clone];
          });
        }
        // Keeps each group's images next to each other: a copied group
        // goes just above its original, or `above`'s item.
        images.splice(0, images.length, ...sortByTree(order, groups));
        // Re-adding moves it to the top, so this rebuilds the z-order.
        for (const image of images) world.addChild(image.view);
        updateHover();
        return added;
      };
      // Adds clones of `items` moved by `shift` as one undo step.
      const addClones = (
        items: BoardItem[],
        itemGroups: Group[],
        shift: Point,
      ) => {
        history.commit(placeClones(items, itemGroups, shift));
      };
      // Adds clones of `items` and of `itemGroups`, the groups they are in,
      // keeping their layout, centered on `at` (client coordinates), or on
      // the screen when omitted.
      const paste = (
        items: BoardItem[],
        itemGroups: Group[],
        at: Point | null,
      ) => {
        const box = boundsWithFrames(
          items,
          new Map(itemGroups.map((group) => [group.id, group])),
        );
        const rect = host.getBoundingClientRect();
        const screenX = at ? at.x - rect.left : app.screen.width / 2;
        const screenY = at ? at.y - rect.top : app.screen.height / 2;
        const shift = {
          x: (screenX - world.x) / world.scale.x - (box.left + box.right) / 2,
          y: (screenY - world.y) / world.scale.y - (box.top + box.bottom) / 2,
        };
        // Snaps the group as a whole, so its layout stays.
        if (grid.snap) {
          const snap = snapBox(
            {
              left: box.left + shift.x,
              top: box.top + shift.y,
              right: box.right + shift.x,
              bottom: box.bottom + shift.y,
            },
            grid.size,
          );
          shift.x += snap.x;
          shift.y += snap.y;
        }
        // As in Figma: just above the selection's topmost item, in its
        // group, or on top of the board when nothing is selected. In a
        // layout group, after the selected items there in the rows: just
        // below the lowest.
        const topmost = images.findLast((image) => selected.has(image));
        let parentId: string | null = null;
        if (topmost) {
          const units = selectionIds();
          parentId = parentOf(
            [topmost.id, ...ancestorsOf(topmost.parentId, groups)].find((id) =>
              units.has(id),
            )!,
          );
        }
        const below =
          parentId !== null && groups.get(parentId)!.layout
            ? images.find(
                (image) =>
                  selected.has(image) &&
                  ancestorsOf(image.parentId, groups).includes(parentId),
              )
            : undefined;
        history.commit(
          placeClones(items, itemGroups, shift, {
            parentId,
            above: topmost ?? null,
            below,
          }),
        );
      };
      window.addEventListener(
        "keydown",
        (e) => {
          const isCopy = matchesShortcut(e, SHORTCUTS.copy);
          const isCut = matchesShortcut(e, SHORTCUTS.cut);
          if (!isCopy && !isCut) return;
          // Text fields keep their own clipboard.
          if (isTextField(e.target) || keysBusy()) return;
          // Nothing to do: leave the key to the browser.
          if (!selected.size) return;
          e.preventDefault();
          // A drag in progress would commit over cut, like undo.
          if (pressed && isCut) return;
          copySelected();
          if (isCut) removeSelected();
        },
        { signal: listeners.signal },
      );
      // Pastes what the system clipboard holds, `files` and `text`, at `at`:
      // media wins, then text (URLs too) unless it is what copying items
      // wrote, then the items copied on a board. False with nothing to
      // paste.
      const pasteClipboard = (
        files: File[],
        text: string,
        at: Point | null,
      ) => {
        if (files.length) {
          events.onPasteFiles(files, at ?? undefined);
          return true;
        }
        // Line breaks as a textarea takes them.
        text = text.replace(/\r\n?/g, "\n");
        const isText = text.trim() !== "" && text !== clipboardText;
        if (!isText && !clipboard.length) return false;
        // A drag in progress would commit over it, like undo.
        if (pressed) return true;
        if (isText) void pasteText(text, at);
        else paste(clipboard, clipboardGroups, at);
        return true;
      };
      // Ctrl/⌘ V is handled on the paste event, not keydown, since only it
      // reads the system clipboard without asking. Canceling the keydown
      // would cancel it.
      window.addEventListener(
        "paste",
        (e) => {
          // Text fields keep their own clipboard.
          if (isTextField(e.target) || keysBusy()) return;
          const files = [...(e.clipboardData?.files ?? [])].filter((file) =>
            isMediaType(file.type),
          );
          const text = e.clipboardData?.getData("text/plain") ?? "";
          if (pasteClipboard(files, text, pointer)) e.preventDefault();
        },
        { signal: listeners.signal },
      );
      // Adds `value` as new auto-width text, as `T` would, centered on `at`
      // like pasted items. Cut to the length a text takes, as a textarea
      // cuts it, never between the halves of a character. Placed once its fonts
      // load, so its frame fits them.
      const pasteText = async (value: string, at: Point | null) => {
        let cut = value.slice(0, TEXT_MAX_LENGTH);
        if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
        const text = newText(cut, world);
        await loadFonts(text.fontSize, text.text);
        // Things that came on meanwhile would commit over it.
        if (!listeners.signal.aborted && !pressed && !keysBusy()) {
          text.fit();
          paste([text], [], at);
          requestRender();
        }
        text.destroy();
      };
      // Adds copies of the selection down and right of the originals, so
      // they show. By one grid cell when snapping, so the copies stay on the
      // grid.
      const duplicateSelected = () => {
        const offset = grid.snap ? grid.size * zoomOf(world) : DUPLICATE_OFFSET;
        addClones(
          images.filter((image) => selected.has(image)),
          groupsIn(selectionIds(), groups),
          { x: offset / world.scale.x, y: offset / world.scale.y },
        );
      };
      window.addEventListener(
        "keydown",
        (e) => {
          if (!matchesShortcut(e, SHORTCUTS.duplicate)) return;
          if (isTextField(e.target)) return;
          // Even with nothing to duplicate: the browser would bookmark the
          // page.
          e.preventDefault();
          // A drag in progress would commit over it, like undo.
          if (keysBusy() || pressed || !selected.size) return;
          duplicateSelected();
        },
        { signal: listeners.signal },
      );
      // Gives `group` `style`, keeping its frame's top-left: the children
      // move by what the padding and border grew by. False when it has it
      // already.
      const restyle = (group: Group, style: GroupStyle) => {
        if (sameStyle(style, group.style)) return false;
        const was = frameInset(group.style);
        const now = frameInset(style);
        const dx = now.x - was.x;
        const dy = now.y - was.y;
        group.style = style;
        if (dx || dy) {
          for (const image of imagesIn([group.id], images, groups)) {
            image.x += dx;
            image.y += dy;
          }
          // So the layout groups around it don't take that for a move of
          // the group and move it again.
          layouts.remember();
        }
        return true;
      };
      edit = {
        copy: () => {
          if (selected.size) copySelected();
        },
        paste: async (at) => {
          // As the paste event would get it. The browser may ask first;
          // refused, or not supported, only the board's items paste.
          const files: File[] = [];
          let text = "";
          try {
            for (const item of await navigator.clipboard.read()) {
              const type = item.types.find(isMediaType);
              if (type) {
                const blob = await item.getType(type);
                // The name the paste event gives.
                files.push(
                  new File([blob], `image.${type.split("/")[1]}`, { type }),
                );
              } else if (item.types.includes("text/plain")) {
                text ||= await (await item.getType("text/plain")).text();
              }
            }
          } catch {
            // Only the board's items.
          }
          // Things that came on meanwhile would commit over it.
          if (listeners.signal.aborted || keysBusy()) return;
          pasteClipboard(files, text, at ?? pointer);
          requestRender();
        },
        duplicate: () => {
          if (selected.size) duplicateSelected();
        },
        remove: () => {
          if (selected.size) removeSelected();
        },
        flip: (vertical) => {
          if (selected.size) flipSelected(vertical);
        },
        reorder: (toFront) => {
          if (selected.size) reorderSelected(toFront);
        },
        move: (parentId, index) => {
          if (selected.size) moveSelected(parentId, index);
        },
        rename: (id, name) => {
          const group = groups.get(id);
          if (!group || group.name === name) return;
          group.name = name;
          history.commit();
        },
        style: (id, patch, merge) => {
          const group = groups.get(id);
          if (!group || !restyle(group, { ...group.style, ...patch })) return;
          const run = `${id} ${Object.keys(patch).sort()}`;
          if (merge && run === styleRun) {
            if (!history.amend()) return;
          } else if (!history.commit()) return;
          styleRun = run;
        },
        textStyle: (id, patch, merge) => {
          const text = images.find((image) => image.id === id);
          if (!(text instanceof BoardText)) return;
          Object.assign(text, patch);
          // New text lines up as last picked.
          if (patch.align || patch.verticalAlign) {
            saveTextAlignDefaults({
              align: text.align,
              verticalAlign: text.verticalAlign,
            });
          }
          text.fit();
          const run = `${id} ${Object.keys(patch).sort()}`;
          if (merge && run === styleRun) {
            if (!history.amend()) return;
          } else if (!history.commit()) return;
          styleRun = run;
        },
        group: () => {
          if (selected.size) groupSelected();
        },
        ungroup: ungroupSelected,
        arrange: arrangeSelected,
        matchHeight: (at) => matchHeightSelected(at ?? null),
        layout: layoutSelected,
        reset: () => {
          if (!selected.size) return;
          // Before the images: `restyle` notes where the layout groups
          // are, which would hide the images' reset from them (children
          // scaled back alike scale the gaps with them).
          for (const group of groupsIn(selectionIds(), groups)) {
            restyle(group, NO_STYLE);
          }
          for (const image of selected) image.reset();
          history.commit();
        },
      };
      window.addEventListener(
        "keydown",
        (e) => {
          // Figma's zoom keys: zoom to 100%, fit every image, fit the
          // selection. Text fields keep the keys that type a character.
          if (isTextField(e.target) && !e.ctrlKey && !e.metaKey) return;
          if (matchesShortcut(e, SHORTCUTS.zoomTo100)) {
            zoomCenter(() => 1);
          } else if (matchesShortcut(e, SHORTCUTS.zoomToFit)) {
            fitAll();
          } else if (matchesShortcut(e, SHORTCUTS.zoomToSelection)) {
            fitSelection();
          } else return;
          updateHover();
          e.preventDefault();
        },
        { signal: listeners.signal },
      );
      let reportedPercent = Math.round(zoomOf(world) * 100);
      let reportedSelection = new Set<BoardItem>();
      let reportedUnits: ReadonlySet<string> = new Set();
      let reportedPlayback: Playback | null = null;
      let reportedGroup: SelectedGroup | null = null;
      let reportedText: SelectedText | null = null;
      // Reports the group selected whole, alone, or else the playback of
      // the only item selected, if it is a GIF or a video, and keeps the
      // bars' element upright and scaled with it: above the group's
      // top-left, or under the GIF or video, centered on the part of it on
      // screen.
      const reportBars = () => {
        const units = selectionIds();
        const group =
          units.size === 1 && !crop.isCropping()
            ? groups.get([...units][0])
            : undefined;
        const [first] = selected;
        const text =
          !group &&
          isSingleLeaf() &&
          first instanceof BoardText &&
          !crop.isCropping()
            ? first
            : null;
        const image =
          !group &&
          selected.size === 1 &&
          isPlayable(first) &&
          !crop.isCropping()
            ? first
            : null;
        const rect = host.getBoundingClientRect();
        // Infinite for a group with no images.
        const frame = group && itemsBox([group.id], images, groups);
        const corners = frame
          ? Number.isFinite(frame.left)
            ? rectCorners(frame)
            : []
          : (text ?? image)
            ? (text ?? image)!.corners()
            : [];
        const box = corners.length
          ? boundsOf(
              corners.map((p) => ({
                x: rect.left + world.x + p.x * world.scale.x,
                y: rect.top + world.y + p.y * world.scale.y,
              })),
            )
          : null;
        const onScreen =
          box !== null &&
          box.left < rect.right &&
          box.right > rect.left &&
          box.top < rect.bottom &&
          box.bottom > rect.top;
        barAnchor.hidden = !onScreen;
        if (box && onScreen) {
          const scale = Math.min(
            PLAYBACK_MAX_SCALE,
            Math.max(PLAYBACK_MIN_SCALE, zoomOf(world)),
          );
          if (group || text) {
            // Above the group or text, from the left of the part of it on
            // screen.
            barAnchor.style.left = `${Math.max(box.left, rect.left)}px`;
            barAnchor.style.top = `${box.top - GROUP_BAR_OFFSET}px`;
            barAnchor.style.transformOrigin = "0 0";
          } else {
            const center =
              (Math.max(box.left, rect.left) +
                Math.min(box.right, rect.right)) /
              2;
            barAnchor.style.left = `${center - PLAYBACK_WIDTH / 2}px`;
            barAnchor.style.top = `${box.bottom + PLAYBACK_OFFSET}px`;
            barAnchor.style.transformOrigin = "50% 0";
          }
          barAnchor.style.width = `${PLAYBACK_WIDTH}px`;
          barAnchor.style.transform = `scale(${scale})`;
        }
        let next: Playback | null = null;
        if (image) {
          const common = {
            playing: image.isPlaying,
            loop: image.loop,
            speed: image.speed,
            anchor: barAnchor,
          };
          next =
            image.asset.kind === "video"
              ? {
                  ...common,
                  kind: "video",
                  muted: image.muted,
                  volume: image.volume,
                  time: image.time,
                  duration: image.duration,
                }
              : {
                  ...common,
                  kind: "animated",
                  frame: image.frameIndex,
                  frameCount: image.asset.frameCount!,
                  source: image.asset.original!,
                };
        }
        const last: Record<string, unknown> | null = reportedPlayback;
        if (
          !next || !last
            ? next !== last
            : Object.entries(next).some(([key, value]) => value !== last[key])
        ) {
          reportedPlayback = next;
          events.onPlaybackChange(next);
        }
        if (
          group?.id !== reportedGroup?.id ||
          group?.style !== reportedGroup?.style
        ) {
          reportedGroup = group
            ? { id: group.id, style: group.style, anchor: barAnchor }
            : null;
          events.onSelectedGroupChange(reportedGroup);
        }
        const textStyle: TextStyle | null = text && {
          fontSize: text.fontSize,
          color: text.color,
          background: text.background,
          align: text.align,
          verticalAlign: text.verticalAlign,
          resize: text.resize,
        };
        if (
          text?.id !== reportedText?.id ||
          (textStyle &&
            (Object.keys(textStyle) as (keyof TextStyle)[]).some(
              (key) => textStyle[key] !== reportedText!.style[key],
            ))
        ) {
          reportedText =
            text && textStyle
              ? { id: text.id, style: textStyle, anchor: barAnchor }
              : null;
          events.onSelectedTextChange(reportedText);
        }
      };
      // Changes from undo and loaded assets wait while a drag
      // or crop holds images they could take away.
      const syncIfIdle = () => {
        if (!history.isStale() && !assetSettled) return;
        if (pressed || crop.isCropping() || textTool!.isEditing()) return;
        itemTween.finish();
        assetSettled = false;
        history.sync();
        updateHover();
      };
      let reportedCamera = cameraOf(world);
      // Reports the view, unflipped, when it moved.
      const reportCamera = () => {
        const camera = cameraOf(world);
        if (world.scale.x < 0) camera.x = app.screen.width - camera.x;
        if (
          camera.x === reportedCamera.x &&
          camera.y === reportedCamera.y &&
          camera.zoom === reportedCamera.zoom
        ) {
          return;
        }
        reportedCamera = camera;
        events.onCameraChange(camera);
      };
      // The board as it was saved, where it was last viewed, or fitted on
      // screen the first time.
      history.sync();
      const camera =
        board.camera ??
        fitCamera(
          world,
          boundsWithFrames(images, groups),
          app.screen.width,
          app.screen.height,
        );
      if (camera) setCamera(world, camera);
      reportedCamera = cameraOf(world);
      renderFrame = () => {
        syncIfIdle();
        // First, so everything below draws the moved view.
        const now = performance.now();
        // Both step, even when the first moved.
        const viewMoved = cameraTween.step(now);
        // After the command that laid them out has started its own slides.
        if (relaidOut.size) {
          const onBoard = new Set(images);
          itemTween.add(
            new Map([...relaidOut].filter(([image]) => onBoard.has(image))),
          );
          relaidOut.clear();
        }
        if (itemTween.step(now) || viewMoved) {
          updateHover();
          requestRender();
        }
        drawGrid(gridLines, grid, world, app.screen);
        // Images being added move with the board, above it.
        pendingLayer.position.copyFrom(world.position);
        pendingLayer.scale.copyFrom(world.scale);
        // Deselected: back to the still frame. Off screen and deleted ones
        // stop in `updateImages`.
        for (const image of playing) {
          if (!selected.has(image)) image.stop();
        }
        const cropped = crop.image();
        groupLayers.update(images, groups, [
          ...(cropped ? [cropped] : []),
          ...layoutUi!.lifted(),
        ]);
        updateImages(
          [...images, ...pending],
          world,
          app.screen,
          app.renderer.resolution,
          cameraTween.running() || itemTween.running(),
        );
        for (const image of playing) {
          if (!image.hasPlayer) playing.delete(image);
        }
        overlay.clear();
        if (crop.isCropping()) {
          transform.hide();
          crop.draw();
        } else if (textTool!.isEditing()) {
          transform.hide();
          selection.draw();
          textTool!.draw();
        } else {
          selection.draw();
          transform.draw();
          layoutUi!.draw();
          textTool!.draw();
        }
        // A camera move reports where it ends, so the zoom field shows the
        // new value at once instead of counting through each frame's.
        const zoom = cameraTween.target()?.zoom ?? zoomOf(world);
        const percent = Math.round(zoom * 100);
        if (percent !== reportedPercent) {
          reportedPercent = percent;
          events.onZoomChange(zoom);
        }
        // Every selection change renders, so this catches them all. The
        // units change without the images too: grouping, a pick in the
        // layers panel.
        const units = selectionIds();
        if (
          selected.size !== reportedSelection.size ||
          [...selected].some((image) => !reportedSelection.has(image)) ||
          units.size !== reportedUnits.size ||
          [...units].some((id) => !reportedUnits.has(id))
        ) {
          reportedSelection = new Set(selected);
          reportedUnits = units;
          events.onSelectionChange(
            [...selected].map((image) => image.id),
            [...units],
          );
        }
        reportBars();
        reportCamera();
        // Saves where GIFs and videos stopped, once their frame is stored.
        history.saveSettings();
        app.render();
        // Keep going until the textures asked for above have loaded.
        if ([...images, ...pending].some((image) => image.isLoading)) {
          requestRender();
        }
      };
      // Every board change comes from one of these (or a toolbar command).
      // Capture: runs even when a host listener stops the event.
      for (const type of [
        "pointerdown",
        "pointermove",
        "pointerup",
        "pointercancel",
        "pointerleave",
        "dblclick",
        "wheel",
        "keydown",
        "keyup",
        "resize",
      ]) {
        window.addEventListener(type, requestRender, {
          capture: true,
          signal: listeners.signal,
        });
      }
      // Draws the board as loaded; renders on until its textures are in.
      requestRender();
    });

  // Zooms around the center of the screen, animated, to `zoom` of the
  // current zoom. Starts from where a move in progress is heading, so quick
  // presses add up instead of each cutting the last one short.
  const zoomCenter = (zoom: (from: number) => number) => {
    if (!ready) return;
    const from = cameraTween.target() ?? cameraOf(world);
    moveCamera(
      zoomCamera(
        world,
        app.screen.width / 2,
        app.screen.height / 2,
        zoom(from.zoom),
        from,
      ),
    );
  };

  // Moves the view to `camera`, animated; does nothing with null.
  const moveCamera = (camera: Camera | null) => {
    if (!camera) return;
    cameraTween.start(camera);
    requestRender();
  };
  // Fits every item; does nothing with none.
  const fitAll = () => {
    if (!ready) return;
    moveCamera(
      fitCamera(
        world,
        boundsWithFrames(images, groups),
        app.screen.width,
        app.screen.height,
      ),
    );
  };
  // Fits the selection; does nothing with none selected.
  const fitSelection = () => {
    if (!ready) return;
    moveCamera(
      fitCamera(
        world,
        itemsBox(selectionIds(), images, groups),
        app.screen.width,
        app.screen.height,
      ),
    );
  };

  // Runs an edit command from outside the keyboard (e.g. the menu).
  const runEdit = (command: () => void) => {
    // A drag in progress would commit over it, like undo.
    if (!ready || pressed) return;
    itemTween.finish();
    applyCrop();
    command();
    requestRender();
  };

  const undo = () => {
    if (!ready || pressed) return;
    itemTween.finish();
    applyCrop();
    history.undo();
    // The step selects its images; the groups may have changed around
    // them, so the selected items are found from those again.
    picked = null;
    updateHover();
    requestRender();
  };
  const redo = () => {
    if (!ready || pressed) return;
    itemTween.finish();
    applyCrop();
    history.redo();
    // As in `undo`.
    picked = null;
    updateHover();
    requestRender();
  };

  return {
    zoomIn: () => zoomCenter((zoom) => zoom * ZOOM_STEP),
    zoomOut: () => zoomCenter((zoom) => zoom / ZOOM_STEP),
    setZoom: (zoom) => zoomCenter(() => zoom),
    zoomTo100: () => zoomCenter(() => 1),
    fitToScreen: fitAll,
    fitSelection,
    addImages: async (files, at, onFileStart, onFileDone, signal) => {
      if (!ready) return 0;
      const maxTextureSide = getMaxTextureSide(app);
      const downscale = boardDownscaleImages(board.doc);
      // Where the images go, fixed now: the view may move while they decode.
      const rect = host.getBoundingClientRect();
      const screenX = at ? at.x - rect.left : app.screen.width / 2;
      const screenY = at ? at.y - rect.top : app.screen.height / 2;
      const center = {
        x: (screenX - world.x) / world.scale.x,
        y: (screenY - world.y) / world.scale.y,
      };
      // This batch's images, in the order they got ready.
      const added: BoardImage[] = [];
      // Set when the batch stops early: storage full, or cancelled.
      let stopped = signal?.aborted ?? false;
      // Set once the batch ends; files still decoding then are dropped.
      let ended = false;
      const stop = () => (stopped = true);
      signal?.addEventListener("abort", stop);
      let next = 0;
      // Takes the next file until none is left. A few run at once, so one
      // slow file doesn't hold up the rest.
      const work = async () => {
        while (!stopped && !disposed && next < files.length) {
          const i = next++;
          const file = files[i];
          onFileStart?.(i);
          let image: BoardImage | undefined;
          try {
            const asset = await importAsset(file, maxTextureSide, downscale);
            addAsset(asset);
            image = new BoardImage(
              asset,
              // The file name without its extension.
              file.name.replace(/\.[^.]*$/, ""),
            );
            await image.init();
          } catch (error) {
            image?.destroy();
            if (ended || disposed) return;
            const full = isQuotaError(error);
            if (full) stopped = true;
            onFileDone?.(
              i,
              false,
              full
                ? new AppError("quotaExceeded", 0, { cause: error })
                : error instanceof AppError
                  ? error
                  : undefined,
            );
            continue;
          }
          if (ended || disposed) {
            image.destroy();
            return;
          }
          // Centered on the point, snapped to the grid when snap is on, and
          // above the images ready before it.
          image.x = center.x;
          image.y = center.y;
          if (grid.snap) {
            const shift = snapBox(image.bounds(), grid.size);
            image.x += shift.x;
            image.y += shift.y;
          }
          pendingLayer.addChild(image.view);
          pending.push(image);
          added.push(image);
          onFileDone?.(i, true);
          // It may now hide the hovered image.
          updateHover();
          requestRender();
        }
      };
      const workers = Promise.all(
        Array.from({ length: Math.min(ADD_CONCURRENCY, files.length) }, work),
      );
      // Cancelling ends the batch at once, without waiting for the files
      // still decoding.
      await new Promise<void>((resolve) => {
        void workers.then(() => resolve());
        signal?.addEventListener("abort", () => resolve());
      });
      signal?.removeEventListener("abort", stop);
      // A drag in progress would be recorded halfway into the batch's step.
      await whenReleased();
      ended = true;
      // `destroy` has freed them.
      if (disposed) return 0;
      for (const image of added) {
        pending.splice(pending.indexOf(image), 1);
        image.grayscale = grayscale;
        world.addChild(image.view);
        images.push(image);
      }
      if (!added.length) return 0;
      // One undo step for the whole batch.
      itemTween.finish();
      history.commit(added);
      updateHover();
      requestRender();
      return added.length;
    },
    undo,
    redo,
    selectAll: (type) => selectAll(type),
    selectItems: (ids) => selectItems(ids),
    hoverItem: (id) => hoverItem(id),
    copy: () => runEdit(edit.copy),
    paste: (at) => runEdit(() => edit.paste(at)),
    duplicate: () => runEdit(edit.duplicate),
    deleteSelected: () => runEdit(edit.remove),
    flipSelection: (vertical = false) => runEdit(() => edit.flip(vertical)),
    bringToFront: () => runEdit(() => edit.reorder(true)),
    sendToBack: () => runEdit(() => edit.reorder(false)),
    moveSelection: (parentId, index) =>
      runEdit(() => edit.move(parentId, index)),
    // Even while a pointer is pressed, unlike other edits: the rename field
    // applies on blur, which a press elsewhere causes before it has changed
    // anything. At once, so the panel never shows the old name in between.
    renameGroup: (id, name) => {
      if (!ready) return;
      itemTween.finish();
      applyCrop();
      edit.rename(id, name);
      requestRender();
    },
    // Even while a pointer is pressed, as renameGroup: its fields apply on
    // blur.
    setGroupStyle: (id, style, merge = false) => {
      if (!ready) return;
      itemTween.finish();
      applyCrop();
      edit.style(id, style, merge);
      requestRender();
    },
    // Even while a pointer is pressed, as setGroupStyle.
    setTextStyle: (id, style, merge = false) => {
      if (!ready) return;
      itemTween.finish();
      applyCrop();
      edit.textStyle(id, style, merge);
      requestRender();
    },
    groupSelection: () => runEdit(edit.group),
    ungroupSelection: () => runEdit(edit.ungroup),
    arrange: (tight = false) => runEdit(() => edit.arrange(tight)),
    matchHeight: (at) => runEdit(() => edit.matchHeight(at)),
    resetSelected: () => runEdit(edit.reset),
    layoutSelection: () => runEdit(edit.layout),
    closeGapInput: (gap) => layoutUi?.closeGapInput(gap),
    setTextTool: (on) => {
      if (!ready || pressed) return;
      applyCrop();
      textTool!.setActive(on);
    },
    editText: () => runEdit(() => textTool!.editSelected()),
    selectAt: (at) => selectAt(at),
    setGrid: (config) => {
      grid = config;
      requestRender();
    },
    toggleGrayscale: () => {
      // A drag in progress would commit over it, like undo.
      if (!ready || pressed) return;
      if (!images.length) {
        grayscale = !grayscale;
        reportGrayscale();
        return;
      }
      itemTween.finish();
      applyCrop();
      const targets = selected.size ? [...selected] : images;
      const on = !targets.every((image) => image.grayscale);
      for (const image of targets) image.grayscale = on;
      history.commit();
      requestRender();
    },
    setFlipped: (flipped) => {
      if (!ready || flipped === world.scale.x < 0) return;
      // Its cameras are for the unflipped view.
      cameraTween.stop();
      // Negative scale.x mirrors the world; screen <-> world conversions
      // (x - world.x) / scale.x stay correct as they are.
      world.scale.x = -world.scale.x;
      world.x = app.screen.width - world.x;
      requestRender();
    },
    setPlaying,
    stepFrame,
    setMuted,
    seekFrame: (index) => {
      for (const image of selectedAnimated()) {
        image.seek(index, requestRender);
        playing.add(image);
      }
      requestRender();
    },
    seekTime: (seconds) => {
      for (const image of selectedPlayable()) {
        if (image.asset.kind !== "video") continue;
        image.seekTime(seconds, requestRender);
        playing.add(image);
      }
      requestRender();
    },
    setVolume: (volume) => {
      // Playing videos apply it on their next frame.
      for (const image of selected) {
        if (!(image instanceof BoardImage) || image.asset.kind !== "video") {
          continue;
        }
        image.volume = volume;
        image.muted = volume === 0;
      }
      requestRender();
    },
    setLoop: (loop) => {
      // Playing videos apply it on their next frame.
      for (const image of selectedPlayable()) image.loop = loop;
      requestRender();
    },
    setSpeed: (speed) => {
      for (const image of selectedPlayable()) image.speed = speed;
      requestRender();
    },
    thumbnail: () => renderThumbnail(images, groups),
    destroy: () => {
      disposed = true;
      listeners.abort();
      cancelAnimationFrame(frameId);
      history.destroy();
      releaseRefs();
      releasePendingRefs();
      // Before app.destroy, which does not free textures.
      for (const image of [...images, ...pending]) image.destroy();
      // Destroying before init resolves throws; the init callback cleans up.
      if (ready) app.destroy(true, { children: true });
    },
  };
}

// Images bigger than this fail to upload, so `display` is capped to it.
function getMaxTextureSide(app: Application): number {
  const renderer = app.renderer;
  if ("gl" in renderer)
    return renderer.gl.getParameter(renderer.gl.MAX_TEXTURE_SIZE);
  if ("gpu" in renderer)
    return renderer.gpu.device.limits.maxTextureDimension2D;
  return VARIANT_SIDE.display;
}
