import { AlignBoxBottomCenter as IconAlignBottom } from "pulsoicon-react/icons/align-box-bottom-center";
import { AlignBoxCenterMiddle as IconAlignMiddle } from "pulsoicon-react/icons/align-box-center-middle";
import { AlignBoxTopCenter as IconAlignTop } from "pulsoicon-react/icons/align-box-top-center";
import { Background as IconFill } from "pulsoicon-react/icons/background";
import { Italic as IconItalic } from "pulsoicon-react/icons/italic";
import { LetterB as IconBold } from "pulsoicon-react/icons/letter-b";
import { TextAlignCenter as IconAlignCenter } from "pulsoicon-react/icons/text-align-center";
import { TextAlignEnd as IconAlignRight } from "pulsoicon-react/icons/text-align-end";
import { TextAlignStart as IconAlignLeft } from "pulsoicon-react/icons/text-align-start";
import { TextBox as IconFixed } from "pulsoicon-react/icons/text-box";
import { TextSize as IconFontSize } from "pulsoicon-react/icons/text-size";
import { TextWrap as IconWrap } from "pulsoicon-react/icons/text-wrap";
import { TextWrapDisabled as IconWrapOff } from "pulsoicon-react/icons/text-wrap-disabled";
import { Underline as IconUnderline } from "pulsoicon-react/icons/underline";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { FONT_SIZE_MAX, FONT_SIZE_MIN } from "@/canvas/board-text";
import { ColorInput } from "@/components/form/color-input";
import { NumberField } from "@/components/form/number-field";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/overlay/tooltip";
import { Separator } from "@/components/ui/separator";
import { ToolbarButton } from "@/components/widget/toolbar/toolbar-button";
import { isTextField } from "@/lib/dom";
import { useBoardStore } from "@/stores/board";

// Bar above the top-left of the text selected alone: font size, bold,
// italic and underline, color of the letters and of the background (with a
// toggle for none), horizontal
// and vertical alignment (vertical only for a fixed frame), and how the
// frame sizes. Each change is an undo step; a drag in a color picker or on
// the size field's icon is one (see NumberField). The canvas places and
// scales the element it renders into, as for the group bar.
export function TextStyleBar() {
  const { t } = useTranslation();
  const canvas = useBoardStore((s) => s.canvas);
  const text = useBoardStore((s) => s.selectedText);

  if (!text) return null;
  const { id, style } = text;
  const aligns = [
    { value: "left", label: t("textStyle.alignLeft"), Icon: IconAlignLeft },
    {
      value: "center",
      label: t("textStyle.alignCenter"),
      Icon: IconAlignCenter,
    },
    { value: "right", label: t("textStyle.alignRight"), Icon: IconAlignRight },
  ] as const;
  const verticalAligns = [
    { value: "top", label: t("textStyle.alignTop"), Icon: IconAlignTop },
    {
      value: "middle",
      label: t("textStyle.alignMiddle"),
      Icon: IconAlignMiddle,
    },
    {
      value: "bottom",
      label: t("textStyle.alignBottom"),
      Icon: IconAlignBottom,
    },
  ] as const;
  const toggles = [
    { key: "bold", label: t("textStyle.bold"), Icon: IconBold },
    { key: "italic", label: t("textStyle.italic"), Icon: IconItalic },
    { key: "underline", label: t("textStyle.underline"), Icon: IconUnderline },
  ] as const;
  const resizes = [
    { value: "auto-width", label: t("textStyle.autoWidth"), Icon: IconWrapOff },
    { value: "auto-height", label: t("textStyle.autoHeight"), Icon: IconWrap },
    { value: "fixed", label: t("textStyle.fixed"), Icon: IconFixed },
  ] as const;
  return createPortal(
    <div
      className="pointer-events-auto absolute bottom-0 left-0 flex w-max items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 p-1 shadow-sm shadow-zinc-950/80"
      // The buttons leave the focus where it is, so text being edited stays
      // in editing and takes the change. The fields still take it.
      onMouseDown={(e) => {
        if (!isTextField(e.target)) e.preventDefault();
      }}
    >
      <Tooltip>
        {/* Hover only, like macOS help tags: not while typing. */}
        <TooltipTrigger asChild onFocus={(e) => e.preventDefault()}>
          <div>
            <NumberField
              className="w-20"
              aria-label={t("textStyle.fontSize")}
              value={style.fontSize}
              min={FONT_SIZE_MIN}
              max={FONT_SIZE_MAX}
              onValueChange={(fontSize, merge) =>
                canvas?.setTextStyle(id, { fontSize }, merge)
              }
              addon={<IconFontSize animated={false} />}
            />
          </div>
        </TooltipTrigger>
        <TooltipContent>{t("textStyle.fontSize")}</TooltipContent>
      </Tooltip>
      {toggles.map(({ key, label, Icon }) => (
        <ToolbarButton
          key={key}
          tooltip={label}
          active={style[key]}
          aria-pressed={style[key]}
          onClick={() => canvas?.setTextStyle(id, { [key]: !style[key] })}
        >
          <Icon animated={false} solid={style[key]} />
        </ToolbarButton>
      ))}
      <Separator orientation="vertical" className="mx-1 my-1.5" />
      <Tooltip>
        <TooltipTrigger asChild onFocus={(e) => e.preventDefault()}>
          <div>
            <ColorInput
              // Starts over for another text.
              key={id}
              aria-label={t("textStyle.color")}
              value={style.color}
              onValueChange={(color, merge) =>
                canvas?.setTextStyle(id, { color }, merge)
              }
            />
          </div>
        </TooltipTrigger>
        <TooltipContent>{t("textStyle.color")}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild onFocus={(e) => e.preventDefault()}>
          <div>
            <ColorInput
              key={id}
              aria-label={t("textStyle.backgroundColor")}
              value={style.backgroundColor}
              // Picking a color turns a background that is off on.
              onValueChange={(background, merge) =>
                canvas?.setTextStyle(
                  id,
                  { background, backgroundColor: background },
                  merge,
                )
              }
            />
          </div>
        </TooltipTrigger>
        <TooltipContent>{t("textStyle.backgroundColor")}</TooltipContent>
      </Tooltip>
      <ToolbarButton
        tooltip={t("textStyle.background")}
        active={style.background !== null}
        aria-pressed={style.background !== null}
        onClick={() =>
          canvas?.setTextStyle(id, {
            background:
              style.background === null ? style.backgroundColor : null,
          })
        }
      >
        <IconFill animated={false} solid={style.background !== null} />
      </ToolbarButton>
      <Separator orientation="vertical" className="mx-1 my-1.5" />
      {aligns.map(({ value, label, Icon }) => (
        <ToolbarButton
          key={value}
          tooltip={label}
          active={style.align === value}
          aria-pressed={style.align === value}
          onClick={() => canvas?.setTextStyle(id, { align: value })}
        >
          <Icon animated={false} />
        </ToolbarButton>
      ))}
      <Separator orientation="vertical" className="mx-1 my-1.5" />
      {verticalAligns.map(({ value, label, Icon }) => (
        <ToolbarButton
          key={value}
          tooltip={label}
          // Only a fixed frame has room to place the lines in.
          disabled={style.resize !== "fixed"}
          active={style.verticalAlign === value}
          aria-pressed={style.verticalAlign === value}
          onClick={() => canvas?.setTextStyle(id, { verticalAlign: value })}
        >
          <Icon animated={false} />
        </ToolbarButton>
      ))}
      <Separator orientation="vertical" className="mx-1 my-1.5" />
      {resizes.map(({ value, label, Icon }) => (
        <ToolbarButton
          key={value}
          tooltip={label}
          active={style.resize === value}
          aria-pressed={style.resize === value}
          onClick={() => canvas?.setTextStyle(id, { resize: value })}
        >
          <Icon animated={false} />
        </ToolbarButton>
      ))}
    </div>,
    text.anchor,
  );
}
