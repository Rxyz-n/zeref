import { create } from "zustand";

import type {
  BoardCanvas,
  LayerItem,
  Playback,
  SelectedGroup,
  SelectedText,
} from "@/canvas";
import { DEFAULT_GRID, type GridConfig } from "@/lib/grid";
import { isMiniSupported, openMiniWindow } from "@/lib/mini-window";
import { DEFAULT_BOARD_NAME } from "@/storage/board-doc";

// Whether the Mini window is opening: a second request would replace it.
let miniOpening = false;

// State of the open board. The store outlives the board page, so the page
// resets it on unmount. The page loads the name and grid from storage and
// saves them back.
interface BoardState {
  // Id of the open board; null while none is.
  boardId: string | null;
  // Live Pixi canvas; null while the board page is not mounted. Send
  // commands to it (zoom, add images); it is not React state.
  canvas: BoardCanvas | null;
  // Board data, not UI text, so the default is "Untitled" in every language.
  name: string;
  // Current zoom as a scale factor (1 = 100%). Written by the canvas.
  zoom: number;
  // Whether the canvas has a step to undo / redo. Written by the canvas.
  canUndo: boolean;
  canRedo: boolean;
  // Whether every image is black and white. Written by the canvas.
  grayscale: boolean;
  // Number of items on the board. Written by the canvas.
  itemCount: number;
  // Items on the board, in z-order (bottom first). Written by the canvas.
  items: LayerItem[];
  // Number of selected items. Written by the canvas.
  selectedCount: number;
  // Ids of the selected images. Written by the canvas.
  selectedIds: ReadonlySet<string>;
  // Ids of what the selection holds as whole items, images or groups: a
  // group's own id when it is selected rather than its images. Written by
  // the canvas.
  selectedUnits: ReadonlySet<string>;
  grid: GridConfig;
  // View mirrored left to right. View only: not saved with the board.
  flipped: boolean;
  // Whether the layers panel is open. View only: not saved with the board.
  hierarchyOpen: boolean;
  // A layout group's gap input mode: the gap and the element the canvas
  // keeps above the clicked gap, for the input. Written by the canvas.
  gapInput: { gap: number; axis: "x" | "y"; anchor: HTMLElement } | null;
  // Playback of the GIF or video for the playback bar, while it is the only
  // item selected. Written by the canvas.
  playback: Playback | null;
  // The group selected whole, alone, for the group bar. Written by the
  // canvas.
  selectedGroup: SelectedGroup | null;
  // The text selected alone, for the text bar. Written by the canvas.
  selectedText: SelectedText | null;
  // Whether the text tool is on. Written by the canvas.
  textTool: boolean;
  // The Mini window while the board shows in it; null otherwise. The
  // board page moves the view in and out.
  miniWindow: Window | null;
  rename: (name: string) => void;
  updateGrid: (patch: Partial<GridConfig>) => void;
  toggleFlip: () => void;
  toggleHierarchy: () => void;
  // Opens the Mini window, or closes it. Needs a user gesture.
  toggleMini: () => void;
}

export const useBoardStore = create<BoardState>()((set, get) => ({
  boardId: null,
  canvas: null,
  name: DEFAULT_BOARD_NAME,
  zoom: 1,
  canUndo: false,
  canRedo: false,
  grayscale: false,
  itemCount: 0,
  items: [],
  selectedCount: 0,
  selectedIds: new Set(),
  selectedUnits: new Set(),
  grid: DEFAULT_GRID,
  flipped: false,
  hierarchyOpen: false,
  gapInput: null,
  playback: null,
  selectedGroup: null,
  selectedText: null,
  textTool: false,
  miniWindow: null,
  rename: (name) => set({ name }),
  updateGrid: (patch) => set((s) => ({ grid: { ...s.grid, ...patch } })),
  toggleFlip: () => set((s) => ({ flipped: !s.flipped })),
  toggleHierarchy: () => set((s) => ({ hierarchyOpen: !s.hierarchyOpen })),
  toggleMini: () => {
    const { canvas, miniWindow } = get();
    if (miniWindow) return miniWindow.close();
    if (!canvas || !isMiniSupported || miniOpening) return;
    miniOpening = true;
    openMiniWindow()
      .then(
        (win) => {
          // Left the board while it opened.
          if (get().canvas !== canvas) win.close();
          else set({ miniWindow: win });
        },
        (error) => console.error(error),
      )
      .finally(() => (miniOpening = false));
  },
}));

// Whether arrange (tidy up) has something to pack: 2 or more selected, or
// none selected and 2 or more on the board.
export const selectCanArrange = (s: BoardState) =>
  s.selectedCount >= 2 || (s.selectedCount === 0 && s.itemCount >= 2);

// Whether there is something to lay out in a layout group: anything
// selected but a layout group alone.
export const selectCanLayout = (s: BoardState) =>
  s.selectedUnits.size > 0 &&
  !(
    s.selectedUnits.size === 1 &&
    s.items.some((item) => item.layout && s.selectedUnits.has(item.id))
  );

// Whether a group is among the selected items, for ungroup to show.
export const selectHasSelectedGroup = (s: BoardState) =>
  s.items.some((item) => item.type === "group" && s.selectedUnits.has(item.id));
