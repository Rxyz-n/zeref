import { ArrowAutofitHeight as IconPaddingY } from "pulsoicon-react/icons/arrow-autofit-height";
import { ArrowAutofitWidth as IconPaddingX } from "pulsoicon-react/icons/arrow-autofit-width";
import { Square as IconBorderWidth } from "pulsoicon-react/icons/square";
import { SquareRoundCorner as IconRadius } from "pulsoicon-react/icons/square-round-corner";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { GROUP_FIELD_MAX } from "@/canvas/groups";
import { ColorInput } from "@/components/form/color-input";
import { NumberField } from "@/components/form/number-field";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/overlay/tooltip";
import { Separator } from "@/components/ui/separator";
import { useBoardStore } from "@/stores/board";

// Bar above the top-left of the group selected whole, alone: its
// background's color and opacity, its border's color and width, the corner
// radius of both, and its padding on the left and right, and above and
// below.
// Picking a color turns on a background that is off, but not a border: its
// width stays as it is. A drag on a
// field's icon or unit is one undo step (see NumberField). The canvas
// places and scales the element it renders into; the bar sits on it, from
// its left.
export function GroupStyleBar() {
  const { t } = useTranslation();
  const canvas = useBoardStore((s) => s.canvas);
  const group = useBoardStore((s) => s.selectedGroup);

  if (!group) return null;
  const { id, style } = group;
  return createPortal(
    <div className="pointer-events-auto absolute bottom-0 left-0 flex w-max items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 p-1 shadow-sm shadow-zinc-950/80">
      <Tooltip>
        {/* Hover only, like macOS help tags: not while typing. */}
        <TooltipTrigger asChild onFocus={(e) => e.preventDefault()}>
          <div className="flex items-center gap-1">
            <ColorInput
              // Starts over for another group.
              key={id}
              aria-label={t("groupStyle.fillColor")}
              value={style.fill}
              // The same fields on every change, so a drag in the picker is
              // one undo step.
              onValueChange={(fill, merge) =>
                canvas?.setGroupStyle(
                  id,
                  { fill, fillOpacity: style.fillOpacity || 1 },
                  merge,
                )
              }
            />
            <NumberField
              className="w-16"
              aria-label={t("groupStyle.fillOpacity")}
              value={Math.round(style.fillOpacity * 100)}
              min={0}
              max={100}
              onValueChange={(percent, merge) =>
                canvas?.setGroupStyle(id, { fillOpacity: percent / 100 }, merge)
              }
              addon="%"
            />
          </div>
        </TooltipTrigger>
        <TooltipContent>{t("groupStyle.background")}</TooltipContent>
      </Tooltip>
      <Separator orientation="vertical" className="mx-1 my-1.5" />
      <Tooltip>
        <TooltipTrigger asChild onFocus={(e) => e.preventDefault()}>
          <div className="flex items-center gap-1">
            <ColorInput
              key={id}
              aria-label={t("groupStyle.borderColor")}
              value={style.stroke}
              onValueChange={(stroke, merge) =>
                canvas?.setGroupStyle(id, { stroke }, merge)
              }
            />
            <NumberField
              className="w-16"
              aria-label={t("groupStyle.borderWidth")}
              value={style.strokeWidth}
              min={0}
              max={GROUP_FIELD_MAX}
              onValueChange={(strokeWidth, merge) =>
                canvas?.setGroupStyle(id, { strokeWidth }, merge)
              }
              addon={<IconBorderWidth animated={false} />}
            />
          </div>
        </TooltipTrigger>
        <TooltipContent>{t("groupStyle.border")}</TooltipContent>
      </Tooltip>
      <Separator orientation="vertical" className="mx-1 my-1.5" />
      <Tooltip>
        <TooltipTrigger asChild onFocus={(e) => e.preventDefault()}>
          <div>
            <NumberField
              className="w-16"
              aria-label={t("groupStyle.radius")}
              value={style.radius}
              min={0}
              max={GROUP_FIELD_MAX}
              onValueChange={(radius, merge) =>
                canvas?.setGroupStyle(id, { radius }, merge)
              }
              addon={<IconRadius animated={false} />}
            />
          </div>
        </TooltipTrigger>
        <TooltipContent>{t("groupStyle.radius")}</TooltipContent>
      </Tooltip>
      <Separator orientation="vertical" className="mx-1 my-1.5" />
      <Tooltip>
        <TooltipTrigger asChild onFocus={(e) => e.preventDefault()}>
          <div className="flex items-center gap-1">
            <NumberField
              className="w-16"
              aria-label={t("groupStyle.paddingX")}
              value={style.paddingX}
              min={0}
              max={GROUP_FIELD_MAX}
              onValueChange={(paddingX, merge) =>
                canvas?.setGroupStyle(id, { paddingX }, merge)
              }
              addon={<IconPaddingX animated={false} />}
            />
            <NumberField
              className="w-16"
              aria-label={t("groupStyle.paddingY")}
              value={style.paddingY}
              min={0}
              max={GROUP_FIELD_MAX}
              onValueChange={(paddingY, merge) =>
                canvas?.setGroupStyle(id, { paddingY }, merge)
              }
              addon={<IconPaddingY animated={false} />}
            />
          </div>
        </TooltipTrigger>
        <TooltipContent>{t("groupStyle.padding")}</TooltipContent>
      </Tooltip>
    </div>,
    group.anchor,
  );
}
