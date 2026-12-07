// Presses the board's host listeners took, so the ones registered after skip
// them. Unlike stopping the event, the press still reaches the document,
// where an open menu or popover closes on it.
const claimed = new WeakSet<Event>();

export function claim(e: Event) {
  claimed.add(e);
}

export function isClaimed(e: Event) {
  return claimed.has(e);
}
