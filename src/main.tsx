import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";

import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/700.css";
// Italic text items.
import "@fontsource/be-vietnam-pro/400-italic.css";
import "@fontsource/be-vietnam-pro/700-italic.css";
import "@fontsource-variable/noto-sans-jp";
import "@fontsource-variable/jetbrains-mono";
import "@/styles/index.css";
import "@/lib/i18n";

import { Toaster } from "@/components/overlay/sonner";
import { TooltipProvider } from "@/components/overlay/tooltip";
import { DevMenu } from "@/components/widget/dev-menu";
import { joinApp } from "@/storage/cleanup";

import { router } from "./router";

joinApp();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <RouterProvider router={router} />
      <Toaster />
      {import.meta.env.DEV && <DevMenu />}
    </TooltipProvider>
  </StrictMode>,
);
