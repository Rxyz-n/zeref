// Cursors for the handles of the transform frame and of crop.

const resizeCursors = new Map<number, string>();

// Straight double arrow along `degrees`, the direction of a handle, rounded
// to 5° so few are built. Falls back to the closest built-in arrow.
export function resizeCursor(degrees: number) {
  const d = (((Math.round(degrees / 5) * 5) % 180) + 180) % 180;
  let cursor = resizeCursors.get(d);
  if (!cursor) {
    const arrow = "M3 12l5-5v3.5h8V7l5 5-5 5v-3.5H8V17z";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g transform="rotate(${d} 12 12)"><path d="${arrow}" fill="black" stroke="white" stroke-width="2" stroke-linejoin="round" paint-order="stroke"/></g></svg>`;
    const fallback =
      d < 22.5 || d >= 157.5
        ? "ew-resize"
        : d < 67.5
          ? "nwse-resize"
          : d < 112.5
            ? "ns-resize"
            : "nesw-resize";
    cursor = `url('data:image/svg+xml,${encodeURIComponent(svg)}') 12 12, ${fallback}`;
    resizeCursors.set(d, cursor);
  }
  return cursor;
}

const rotateCursors = new Map<number, string>();

// Curved double arrow turned to `degrees`, rounded to 15° so few are built.
export function rotateCursor(degrees: number) {
  const d = (((Math.round(degrees / 15) * 15) % 360) + 360) % 360;
  let cursor = rotateCursors.get(d);
  if (!cursor) {
    const arc = "M7 16.5A9.5 9.5 0 0 1 16.5 7";
    const heads = "M3.5 14.5 7 19.5l3.5-5zM14.5 3.5 19.5 7l-5 3.5z";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g transform="rotate(${d} 12 12)"><path d="${arc}" fill="none" stroke="white" stroke-width="4.5"/><path d="${heads}" fill="white" stroke="white" stroke-width="2.5" stroke-linejoin="round"/><path d="${arc}" fill="none" stroke="black" stroke-width="1.8"/><path d="${heads}" fill="black"/></g></svg>`;
    cursor = `url('data:image/svg+xml,${encodeURIComponent(svg)}') 12 12, crosshair`;
    rotateCursors.set(d, cursor);
  }
  return cursor;
}
