// localStorage key of the OS that dev builds pretend to run on, "mac" or
// "windows". Set from the dev menu; the real OS when unset.
export const DEV_OS_KEY = "dev:os";
const devOs = import.meta.env.DEV ? localStorage.getItem(DEV_OS_KEY) : null;

// True on macOS and iOS, where shortcuts use ⌘ instead of Ctrl.
export const isMac = devOs
  ? devOs === "mac"
  : /Mac|iPhone|iPad|iPod/.test(navigator.platform);
