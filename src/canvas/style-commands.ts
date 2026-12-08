import type { BoardContext } from "./board-context";
import type { BoardItem } from "./board-item";
import { BoardText } from "./board-text";
import {
  frameInset,
  groupsIn,
  imagesIn,
  NO_STYLE,
  sameStyle,
  type Group,
  type GroupStyle,
} from "./groups";
import { fontsLoaded, loadFonts } from "./text-layout";
import { saveTextAlignDefaults, saveTextFontSize } from "./text-tool";
import type { TextStyle } from "./types";

// Ms after an opacity digit within which a second one makes a two-digit
// percent.
const OPACITY_TYPING_MS = 500;

// Commands on the look of the selection and of groups: opacity, names,
// group and text styles, and reset.
export function setupStyleCommands(
  ctx: BoardContext,
  // Whether text is being edited.
  isEditingText: () => boolean,
) {
  const { images, groups, selected, history, layouts, selectionIds } = ctx;
  // Last opacity digit, while a second one may still follow: when, on which
  // images and groups, and whether it added an undo step for the second to
  // fold into.
  let opacityDigit: {
    digit: number;
    time: number;
    targets: (BoardItem | Group)[];
    committed: boolean;
  } | null = null;
  // Group and fields of the last merged style change, so the next one
  // folds into its undo step.
  let styleRun: string | null = null;
  // Marks the last step while a text it recorded waits for its fonts.
  let refitting: object | null = null;
  // Fits `text` again once the fonts of its letters load, if they have
  // not: until then it measures in a fallback font. Call right after its
  // step is recorded. The new frame folds into that step if nothing came
  // after it and nothing is under way; otherwise the next step records it.
  const fitOnceFontsLoad = (text: BoardText) => {
    if (fontsLoaded(text.fontSize, text, text.text)) return;
    const step = (refitting = {});
    void loadFonts(text.fontSize, text, text.text).then(() => {
      if (!images.includes(text)) return;
      text.fit();
      ctx.requestRender();
      if (refitting !== step || ctx.isPressed() || isEditingText()) return;
      // Still the run it was.
      const run = styleRun;
      history.amend();
      styleRun = run;
    });
  };
  // Sets the selection's opacity from the digit key typed at `time`: 1 to
  // 9 for 10% to 90%, 0 for 100%, or two digits in a row for a percent.
  const typeOpacity = (digit: number, time: number) => {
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
      time - last.time < OPACITY_TYPING_MS &&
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
      opacityDigit = { digit, time, targets, committed };
    }
  };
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
  const renameItem = (id: string, name: string) => {
    const target = groups.get(id) ?? images.find((image) => image.id === id);
    if (!target || target.name === name) return;
    target.name = name;
    history.commit();
  };
  const setGroupStyle = (
    id: string,
    patch: Partial<GroupStyle>,
    merge: boolean,
  ) => {
    const group = groups.get(id);
    if (!group || !restyle(group, { ...group.style, ...patch })) return;
    const run = `${id} ${Object.keys(patch).sort()}`;
    if (merge && run === styleRun) {
      if (!history.amend()) return;
    } else if (!history.commit()) return;
    styleRun = run;
  };
  const setTextStyle = (
    id: string,
    patch: Partial<TextStyle>,
    merge: boolean,
  ) => {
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
    // New text takes the size last picked.
    if (patch.fontSize) saveTextFontSize(text.fontSize);
    text.fit();
    // Text being edited records it with its letters once editing ends.
    if (text.editing) {
      fitOnceFontsLoad(text);
      return;
    }
    const run = `${id} ${Object.keys(patch).sort()}`;
    if (merge && run === styleRun) {
      if (!history.amend()) return;
    } else if (!history.commit()) return;
    styleRun = run;
    // Bold or italic may need font files.
    fitOnceFontsLoad(text);
  };
  const resetSelected = () => {
    if (!selected.size) return;
    // Before the images: `restyle` notes where the layout groups
    // are, which would hide the images' reset from them (children
    // scaled back alike scale the gaps with them).
    for (const group of groupsIn(selectionIds(), groups)) {
      restyle(group, NO_STYLE);
    }
    for (const image of selected) image.reset();
    history.commit();
  };
  return {
    typeOpacity,
    renameItem,
    setGroupStyle,
    setTextStyle,
    fitOnceFontsLoad,
    resetSelected,
    // Ends the two-digit typing and the run of style changes.
    endRun: () => {
      opacityDigit = null;
      styleRun = null;
      refitting = null;
    },
  };
}

export type StyleCommands = ReturnType<typeof setupStyleCommands>;
