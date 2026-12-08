import { isMac } from "@/lib/platform";

export interface Shortcut {
  // Each entry matches `KeyboardEvent.code` (physical key, e.g. "KeyF"), or
  // `KeyboardEvent.key` ignoring case (typed character, e.g. "o"; on
  // non-Latin layouts, the Latin letter of the physical key).
  keys: string[];
  // Ctrl on Windows and Linux, ⌘ on macOS. Must be up when omitted.
  mod?: boolean;
  // Must be up when omitted. "any" accepts the key with or without Shift.
  shift?: boolean | "any";
  // Alt on Windows and Linux, ⌥ on macOS. Must be up when omitted.
  alt?: boolean;
  // Key name shown after the modifiers in menus and tooltips.
  text: string;
  // Key name on macOS, when its keyboard labels the key differently.
  macText?: string;
}

// Every keyboard shortcut in the app. Edit keys and labels here. An array
// binds several key combos to one action; menus show the first.
export const SHORTCUTS = {
  uploadFile: { keys: ["o"], mod: true, text: "O" },
  undo: { keys: ["z"], mod: true, text: "Z" },
  redo: { keys: ["y"], mod: true, text: "Y" },
  selectAll: { keys: ["a"], mod: true, text: "A" },
  copy: { keys: ["c"], mod: true, text: "C" },
  cut: { keys: ["x"], mod: true, text: "X" },
  paste: { keys: ["v"], mod: true, text: "V" },
  duplicate: { keys: ["d"], mod: true, text: "D" },
  // Mac keyboards' delete key sends Backspace.
  delete: { keys: ["Delete", "Backspace"], text: "Del", macText: "⌫" },
  // "=" is the unshifted "+" key on US layouts.
  zoomIn: { keys: ["=", "+"], mod: true, shift: "any", text: "+" },
  zoomOut: { keys: ["-", "_"], mod: true, shift: "any", text: "-" },
  // Figma's zoom keys, matched by code since Shift changes `key` ("!", "@").
  zoomTo100: { keys: ["Digit0"], shift: true, text: "0" },
  // Ctrl/⌘ + 0 also overrides the browser's page zoom reset.
  zoomToFit: [
    { keys: ["Digit1"], shift: true, text: "1" },
    { keys: ["Digit0", "Numpad0"], mod: true, text: "0" },
  ],
  zoomToSelection: { keys: ["Digit2"], shift: true, text: "2" },
  flipCanvas: { keys: ["KeyF"], text: "F" },
  grayscale: { keys: ["KeyG"], text: "G" },
  toggleHierarchy: { keys: ["KeyJ"], mod: true, text: "J" },
  // M alone turns a video's sound off or on.
  miniMode: { keys: ["KeyM"], shift: true, text: "M" },
  flipSelection: { keys: ["KeyH"], shift: true, text: "H" },
  flipSelectionVertical: { keys: ["KeyV"], shift: true, text: "V" },
  // As in Figma.
  bringToFront: { keys: ["BracketRight"], text: "]" },
  sendToBack: { keys: ["BracketLeft"], text: "[" },
  bringForward: { keys: ["BracketRight"], mod: true, text: "]" },
  sendBackward: { keys: ["BracketLeft"], mod: true, text: "[" },
  // As in Figma.
  group: { keys: ["KeyG"], mod: true, text: "G" },
  ungroup: { keys: ["KeyG"], mod: true, shift: true, text: "G" },
  selectChildren: { keys: ["Enter"], text: "Enter", macText: "↩" },
  selectParent: { keys: ["Enter"], shift: true, text: "Enter", macText: "↩" },
  arrange: { keys: ["KeyP"], mod: true, text: "P" },
  // By code: ⌥ changes `key` on macOS ("π").
  arrangeTight: { keys: ["KeyP"], mod: true, alt: true, text: "P" },
  matchHeight: { keys: ["KeyN"], text: "N" },
  // As in YouTube: plays or pauses the selected GIFs and videos.
  togglePlayback: { keys: ["KeyK"], text: "K" },
  // As in YouTube: one frame back or forward on the selected GIFs, paused;
  // 5 seconds on videos, as YouTube's arrow keys.
  // By code: non-Latin layouts type other characters there.
  previousFrame: { keys: ["Comma"], text: "," },
  nextFrame: { keys: ["Period"], text: "." },
  // As in YouTube: turns the sound of the selected videos off or on.
  toggleMute: { keys: ["KeyM"], text: "M" },
  // As in Figma: moves the selection a little, or farther with Shift.
  nudge: {
    keys: ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"],
    shift: "any",
    text: "←↑→↓",
  },
  layoutGroup: { keys: ["KeyA"], shift: true, text: "A" },
  // In a layout group: move the selected child, and narrow or widen the
  // gap. Shift too: a child has no free nudge to go farther with.
  layoutMoveLeft: { keys: ["ArrowLeft"], shift: "any", text: "←" },
  layoutMoveRight: { keys: ["ArrowRight"], shift: "any", text: "→" },
  layoutMoveUp: { keys: ["ArrowUp"], shift: "any", text: "↑" },
  layoutMoveDown: { keys: ["ArrowDown"], shift: "any", text: "↓" },
  layoutGapDown: { keys: ["Minus", "NumpadSubtract"], text: "-" },
  // "+" is Shift + "=" on US layouts.
  layoutGapUp: {
    keys: ["Equal", "NumpadAdd"],
    shift: "any",
    text: "=",
  },
  // As in Figma: 1 to 9 set 10% to 90%, 0 sets 100%. Number row or numpad.
  opacity: {
    keys: Array.from({ length: 10 }, (_, d) => [
      `Digit${d}`,
      `Numpad${d}`,
    ]).flat(),
    text: "0-9",
  },
  // As in Figma: the text tool, and editing the selected text.
  textTool: { keys: ["KeyT"], text: "T" },
  editText: { keys: ["Enter"], text: "Enter", macText: "↩" },
  // As in Photoshop.
  toggleGrid: { keys: ["Quote"], mod: true, text: "'" },
  toggleSnap: { keys: ["Semicolon"], mod: true, shift: true, text: ";" },
  // By character: "?" sits on a different key on each layout.
  shortcutsPanel: { keys: ["?"], shift: "any", text: "?" },
  commandPalette: { keys: ["k"], mod: true, text: "K" },
} satisfies Record<string, Shortcut | Shortcut[]>;

export function matchesShortcut(
  e: KeyboardEvent,
  shortcut: Shortcut | Shortcut[],
) {
  // Non-Latin layouts type e.g. "я" on the Z key, so match by the physical
  // key there ("KeyZ" → "Z"). Latin layouts still match by character, so
  // Ctrl Z follows the Z label on AZERTY or Dvorak.
  const key = /^[ -~]+$/.test(e.key) ? e.key : e.code.replace(/^Key/, "");
  return [shortcut]
    .flat()
    .some(
      ({ keys, mod = false, shift = false, alt = false }) =>
        (e.ctrlKey || e.metaKey) === mod &&
        (shift === "any" || e.shiftKey === shift) &&
        e.altKey === alt &&
        keys.some((k) => k === e.code || k.toLowerCase() === key.toLowerCase()),
    );
}

// Label with the platform's modifiers, e.g. "⇧⌘;" or "Ctrl Shift ;". Mac
// modifiers go in Apple's order: ⌥ ⇧ ⌘.
export function formatShortcut(shortcut: Shortcut | Shortcut[]) {
  const { mod, shift, alt, text, macText = text } = [shortcut].flat()[0];
  const withShift = shift === true;
  if (isMac) {
    return `${alt ? "⌥" : ""}${withShift ? "⇧" : ""}${mod ? "⌘" : ""}${macText}`;
  }
  return [mod && "Ctrl", alt && "Alt", withShift && "Shift", text]
    .filter(Boolean)
    .join(" ");
}
