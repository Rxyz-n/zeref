import { useEffect, useState, type RefObject } from "react";

// Rows rendered past each end of the view, so a fast scroll shows no gap.
const OVERSCAN = 5;

// Range of rows to render, from `start` up to `end`, of a list of `count`
// rows, each `rowHeight` px tall, inside a ScrollArea: the rows in view plus
// a few past each end. `listRef` is the list. Updates only when the range
// changes, not on every scroll.
export function useVirtualList(
  listRef: RefObject<HTMLElement | null>,
  count: number,
  rowHeight: number,
) {
  const [range, setRange] = useState({ start: 0, end: 0 });

  useEffect(() => {
    const list = listRef.current;
    const view = list?.closest("[data-slot=scroll-area-viewport]");
    if (!list || !view) return;
    const update = () => {
      // Top of the view, in px from the list's top.
      const top =
        view.getBoundingClientRect().top - list.getBoundingClientRect().top;
      const start = Math.max(0, Math.floor(top / rowHeight) - OVERSCAN);
      const end = Math.min(
        count,
        Math.ceil((top + view.clientHeight) / rowHeight) + OVERSCAN,
      );
      setRange((r) =>
        r.start === start && r.end === end ? r : { start, end },
      );
    };
    update();
    view.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(view);
    return () => {
      view.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [listRef, count, rowHeight]);

  return range;
}
