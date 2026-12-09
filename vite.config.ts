import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// Content Security Policy. GitHub Pages can't send headers, so it goes in a
// <meta> tag, which can't set `frame-ancestors`. Build only: the dev server
// injects inline scripts for hot reload.
const CSP = [
  "default-src 'self'",
  // WebAssembly for hash-wasm: hashing large files, checksums in board files.
  "script-src 'self' 'wasm-unsafe-eval'",
  // Radix and sonner inject <style> tags.
  "style-src 'self' 'unsafe-inline'",
  // data: for the canvas cursors and small inlined assets.
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  // https: for uploading images from URLs.
  "connect-src 'self' https:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "upgrade-insecure-requests",
].join("; ");

const csp: Plugin = {
  name: "csp",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      attrs: { "http-equiv": "Content-Security-Policy", content: CSP },
      injectTo: "head-prepend",
    },
  ],
};

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages project site: https://<user>.github.io/zeref/.
  base: "/zeref/",
  plugins: [csp, react(), tailwindcss()],
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    watch: {
      // `wrangler dev` writes state into cors-proxy/.wrangler on every proxy
      // request, which made Vite reload the page.
      ignored: ["**/cors-proxy/**"],
    },
  },
});
