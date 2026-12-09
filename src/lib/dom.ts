// True for elements that take typed text, so global shortcuts leave their
// keys alone.
export function isTextField(target: EventTarget | null) {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

// True for MIME types the board can add: images and videos.
export function isMediaType(type: string) {
  return type.startsWith("image/") || type.startsWith("video/");
}

// MIME types by file extension, for files with no type or a generic one.
const MEDIA_TYPES = new Map([
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["png", "image/png"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["avif", "image/avif"],
  ["svg", "image/svg+xml"],
  ["bmp", "image/bmp"],
  ["ico", "image/x-icon"],
  ["mp4", "video/mp4"],
  ["m4v", "video/mp4"],
  ["webm", "video/webm"],
  ["mov", "video/quicktime"],
  ["mkv", "video/x-matroska"],
  ["ogv", "video/ogg"],
]);

// The image or video MIME type a file name's extension stands for, if any.
export function mediaTypeFromName(name: string) {
  const extension = /.\.([^.]+)$/.exec(name)?.[1].toLowerCase();
  return extension && MEDIA_TYPES.get(extension);
}

// The file, typed as an image or video when its name says so but its own
// type doesn't: dropped files can have no type (often .mkv, depending on the
// OS), and servers may send a generic one such as application/octet-stream.
export function withMediaType(file: File) {
  if (isMediaType(file.type)) return file;
  const type = mediaTypeFromName(file.name);
  return type
    ? new File([file], file.name, { type, lastModified: file.lastModified })
    : file;
}

// The file extension of an image or video MIME type, if any: the first one
// MEDIA_TYPES lists for it.
export function extensionOfType(type: string) {
  for (const [extension, media] of MEDIA_TYPES) {
    if (media === type) return extension;
  }
}

// Saves `blob` as a download named `name`.
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Not at once: the browser may start reading the URL after `click`.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
