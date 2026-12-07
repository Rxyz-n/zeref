import { createBrowserRouter } from "react-router";

import HomePage from "@/pages/home";
import NotFoundPage from "@/pages/not-found";
import ShowcasePage from "@/pages/showcase";

export const router = createBrowserRouter(
  [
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
    { path: "*", element: <NotFoundPage /> },
  ],
  {
    // The app is served under a path on GitHub Pages (`base` in vite.config.ts).
    basename: import.meta.env.BASE_URL,
  },
);
