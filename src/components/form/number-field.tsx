// NumberInput in an InputGroup, with an icon or unit after the number. As in
// Figma, dragging that addon left or right changes the number (see
// NumberInput). A button in the addon, e.g. a presets menu, stays a button.
// className goes on the group; the other props on the NumberInput.
import type { VariantProps } from "class-variance-authority";
import { useRef, type ReactNode } from "react";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  type inputGroupVariants,
} from "./input-group";
import { NumberInput, type NumberInputProps } from "./number-input";

export type NumberFieldProps = Omit<
  NumberInputProps,
  "asChild" | "dragHandle" | "size" | "variant"
> &
  VariantProps<typeof inputGroupVariants> & {
    // An icon, or the unit when the number has one (%, px).
    addon: ReactNode;
  };

export function NumberField({
  addon,
  size,
  className,
  ...props
}: NumberFieldProps) {
  const handle = useRef<HTMLDivElement>(null);
  return (
    <InputGroup size={size} className={className}>
      <NumberInput asChild dragHandle={handle} {...props}>
        <InputGroupInput />
      </NumberInput>
      <InputGroupAddon ref={handle} className="cursor-ew-resize">
        {addon}
      </InputGroupAddon>
    </InputGroup>
  );
}
