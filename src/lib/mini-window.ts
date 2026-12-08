// The Mini window: a Document Picture-in-Picture window, which stays on top
// of other apps. Chrome and Edge only, on desktop, over HTTPS or on localhost.
export const isMiniSupported = "documentPictureInPicture" in window;

// Not in TypeScript's DOM types yet.
declare const documentPictureInPicture: {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
};

// Size of the window the first time; the browser keeps the user's after.
const WIDTH = 480;
const HEIGHT = 360;

// Opens the Mini window, with the app's styles and an empty body that fills
// it. Needs a user gesture, as a click or key press. Throws when the browser
// refuses.
export async function openMiniWindow() {
  const win = await documentPictureInPicture.requestWindow({
    width: WIDTH,
    height: HEIGHT,
  });
  // Copied as text, so they apply at once, not once a link has loaded.
  const style = win.document.createElement("style");
  style.textContent = [...document.styleSheets]
    .flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))
    .join("\n");
  win.document.head.append(style);
  win.document.title = document.title;
  win.document.body.className =
    "m-0 h-dvh overflow-hidden bg-zinc-900 select-none";
  return win;
}
