// Adapted from shadcn/ui Sonner, restyled with zinc (dark only) and Fluent icons.
import { CircleAlert as IconErrorCircle } from "pulsoicon-react/icons/circle-alert";
import { CircleCheck as IconCheckmarkCircle } from "pulsoicon-react/icons/circle-check";
import { Info as IconInfo } from "pulsoicon-react/icons/info";
import { LoaderCircle as IconSpinner } from "pulsoicon-react/icons/loader-circle";
import { TriangleAlert as IconWarning } from "pulsoicon-react/icons/triangle-alert";
import type { CSSProperties } from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="dark"
      className="toaster group"
      icons={{
        success: (
          <IconCheckmarkCircle
            animated={false}
            className="size-4 text-green-400"
          />
        ),
        info: <IconInfo animated={false} className="size-4" />,
        warning: (
          <IconWarning animated={false} className="size-4 text-amber-400" />
        ),
        error: (
          <IconErrorCircle animated={false} className="size-4 text-red-400" />
        ),
        loading: (
          <IconSpinner animated={false} className="size-4 animate-spin" />
        ),
      }}
      toastOptions={{
        classNames: {
          toast: "font-sans text-[0.8125rem]",
          description: "text-xs text-zinc-400",
          // Sonner's own button styles win over plain classes, hence `!`.
          actionButton:
            "cursor-default! bg-iris-600! text-iris-50! active:bg-iris-700! focus-visible:ring-3! focus-visible:ring-iris-400!",
        },
      }}
      style={
        {
          "--normal-bg": "var(--color-zinc-800)",
          "--normal-text": "var(--color-zinc-100)",
          "--normal-border": "var(--color-zinc-700)",
          "--border-radius": "var(--radius-lg)",
        } as CSSProperties
      }
      {...props}
    />
  );
}
