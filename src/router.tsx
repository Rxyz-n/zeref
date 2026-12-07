import { createBrowserRouter } from "react-router";

import HomePage from "@/pages/home";
import ShowcasePage from "@/pages/showcase";

export const router = createBrowserRouter([
  { path: "/", element: <HomePage /> },
  {
    path: "/board/:boardId",
    // Lazy so PixiJS stays out of the home page bundle.
    lazy: {
      Component: async () => (await import("@/pages/board")).default,
    },
    // Rendered while the chunk loads on a direct visit; silences the
    // router's missing-fallback warning.
    HydrateFallback: () => null,
  },
  // Temporary UI component showcase.
  { path: "/showcase", element: <ShowcasePage /> },
]);
