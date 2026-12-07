import { z } from "zod";

// Trims first, then accepts only http(s): blocks `javascript:`, `data:` etc.
const httpUrl = z
  .string()
  .trim()
  .pipe(z.url({ protocol: /^https?$/ }));

// Returns the trimmed URL if it is http(s), otherwise null.
export function parseHttpUrl(value: string): string | null {
  return httpUrl.safeParse(value).data ?? null;
}

const MEDIA_EXTENSION =
  /.\.(jpe?g|png|gif|webp|avif|svg|bmp|ico|mp4|webm|mov|m4v|ogv)$/i;

// Last path segment of a URL, used as the file name when it has an image or
// video extension ("photo.jpg"); otherwise the URL itself (e.g.
// "https://example.com/asd", "https://example.com/page.php").
export function getUrlFileName(url: string): string {
  const name = new URL(url).pathname.split("/").pop() ?? "";
  return MEDIA_EXTENSION.test(name) ? name : url;
}
