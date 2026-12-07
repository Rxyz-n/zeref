// Grid settings (docs/PLAN.md, "Schema"). The look is saved with the board;
// `visible` and `snap` are each device's (see `BoardView`).
export interface GridConfig {
  // Shows the grid lines.
  visible: boolean;
  // Items snap to the grid lines while moving and transforming.
  snap: boolean;
  // Distance between two lines, in world px.
  size: number;
  // Every Nth line is a major line; 0 = no major lines.
  majorEvery: number;
  // Line color as #rrggbb.
  color: string;
  // Line opacity, 0 to 1.
  opacity: number;
}

export const DEFAULT_GRID: GridConfig = {
  visible: false,
  snap: false,
  size: 128,
  majorEvery: 4,
  color: "#a1a1aa",
  opacity: 0.25,
};

export const GRID_SIZE_PRESETS = [32, 64, 128, 256, 512];
export const GRID_SIZE_MIN = 32;
export const GRID_SIZE_MAX = 1024;
export const GRID_MAJOR_EVERY_MAX = 100;
