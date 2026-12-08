import type * as Y from "yjs";

import type { AppError } from "@/lib/error";
import type { GridConfig } from "@/lib/grid";

import type { ItemType } from "./board-item";
import type { TextAlign, TextResize, TextVerticalAlign } from "./board-text";
import type { GroupStyle } from "./groups";
import type { ImageAsset } from "./image-asset";
import type { Camera } from "./viewport";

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
  // Renames the item or group with `id` as one undo step.
  renameItem(id: string, name: string): void;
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
  // Whether the text being edited has changes that ending editing would
  // record.
  hasTextChanges(): boolean;
  // Ends editing text without recording its changes.
  cancelTextEdit(): void;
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
  // Moves the view into `target`, such as the body of the Mini window, where
  // the board can only be viewed (a drag pans, the wheel zooms), or back with
  // null. What was on screen stays on screen.
  showIn(target: HTMLElement | null): void;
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
  // Kept while the background is off.
  backgroundColor: string;
  align: TextAlign;
  verticalAlign: TextVerticalAlign;
  resize: TextResize;
  bold: boolean;
  italic: boolean;
  underline: boolean;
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
