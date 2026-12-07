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
