import type { Container } from "pixi.js";

import type { Point } from "./geometry";
import type { Groups } from "./groups";
import { gapKey } from "./layout-gaps";
import { worldToScreen } from "./viewport";

// From the clicked point up to the gap input, in screen px, so it clears
// the pointer.
const GAP_INPUT_OFFSET = 12;

// Gap input mode of a layout group (see setupLayoutGroups): an input for
// its gaps along one axis, which React renders into an element the canvas
// keeps above the clicked point.
export function setupGapInput(
  host: HTMLElement,
  world: Container,
  groups: Groups,
  history: { commit(): boolean },
  // Fires when it opens, with the gap, its axis and the element to put the
  // input in, and with null when it closes.
  onGapInput: (
    input: { gap: number; axis: "x" | "y"; anchor: HTMLElement } | null,
  ) => void,
  signal: AbortSignal,
) {
  // The layout group, the clicked world point, which the input sits above,
  // and the axis of the gaps it sets; null while closed.
  let gapInput: { id: string; at: Point; axis: "x" | "y" } | null = null;
  // Holds the gap input, which React renders into it. In the body, not
  // `host`, so the board's listeners don't take its presses and keys.
  const gapAnchor = document.createElement("div");
  gapAnchor.hidden = true;
  gapAnchor.className = "fixed z-30";
  document.body.append(gapAnchor);
  signal.addEventListener("abort", () => gapAnchor.remove());

  // Centered above the clicked point; shown before React renders the input
  // into it, so the input can take focus.
  const placeGapAnchor = () => {
    gapAnchor.hidden = !gapInput;
    if (!gapInput) return;
    const rect = host.getBoundingClientRect();
    const p = worldToScreen(world, gapInput.at);
    gapAnchor.style.left = `${rect.left + p.x}px`;
    gapAnchor.style.top = `${rect.top + p.y - GAP_INPUT_OFFSET}px`;
    gapAnchor.style.transform = "translate(-50%, -100%)";
  };

  // Opens it for the layout group with `id`, by a click on a gap along
  // `axis` at the world point `at`.
  const openGapInput = (id: string, at: Point, axis: "x" | "y") => {
    gapInput = { id, at, axis };
    placeGapAnchor();
    onGapInput({
      gap: Math.round(groups.get(id)!.layout![gapKey(axis)]),
      axis,
      anchor: gapAnchor,
    });
  };
  // Closes it, setting its gaps to `gap` when given: one undo step, and the
  // rows stay, as with - and =.
  const closeGapInput = (gap?: number) => {
    if (!gapInput) return;
    const { id, axis } = gapInput;
    gapInput = null;
    placeGapAnchor();
    onGapInput(null);
    const layout = groups.get(id)?.layout;
    const key = gapKey(axis);
    if (layout && gap !== undefined && gap !== layout[key]) {
      groups.get(id)!.layout = { ...layout, [key]: gap };
      history.commit();
    }
  };

  return {
    current: () => gapInput,
    open: openGapInput,
    close: closeGapInput,
    // Keeps the input above the clicked point; call it every frame.
    place: placeGapAnchor,
  };
}
