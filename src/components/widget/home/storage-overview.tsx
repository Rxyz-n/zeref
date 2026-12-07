import { liveQuery } from "dexie";
import { Fragment, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/cn";
import { formatSize } from "@/lib/size";
import { measureStorage, type StorageParts } from "@/storage/usage";

interface Estimate {
  usage: number;
  quota: number;
}

// Ring geometry, in px.
const SIZE = 128;
const STROKE = 18;
const CENTER = SIZE / 2;
// Segment border width. The ring sits inside it, so it isn't clipped.
const BORDER = 1;
const OUTER = SIZE / 2 - BORDER / 2;
const INNER = OUTER - STROKE;
// Surface gap between segments, measured midway across the ring.
const GAP = 2;
const MIDDLE = OUTER - STROKE / 2;
const GAP_ANGLE = GAP / MIDDLE;
// Shortest a segment is drawn, after its gaps, midway across the ring.
const MIN_LENGTH = 4;
// Corner radius of a segment.
const CORNER = 4;

function polar(radius: number, angle: number) {
  return `${CENTER + radius * Math.cos(angle)} ${CENTER + radius * Math.sin(angle)}`;
}

// The ring between angles `from` and `to` (radians, clockwise from 3
// o'clock), with rounded corners. Corners shrink to fit a thin segment.
function segmentPath(from: number, to: number) {
  const corner = Math.min(CORNER, ((to - from) * INNER) / 2);
  // Centers of the corners' circles, from the ring's center.
  const outer = OUTER - corner;
  const inner = INNER + corner;
  const outerAngle = Math.asin(corner / outer);
  const innerAngle = Math.asin(corner / inner);
  const outerEdge = Math.sqrt(outer ** 2 - corner ** 2);
  const innerEdge = Math.sqrt(inner ** 2 - corner ** 2);
  const large = (span: number) => (span > Math.PI ? 1 : 0);
  return [
    `M ${polar(outerEdge, from)}`,
    `A ${corner} ${corner} 0 0 1 ${polar(OUTER, from + outerAngle)}`,
    `A ${OUTER} ${OUTER} 0 ${large(to - from - 2 * outerAngle)} 1 ${polar(OUTER, to - outerAngle)}`,
    `A ${corner} ${corner} 0 0 1 ${polar(outerEdge, to)}`,
    `L ${polar(innerEdge, to)}`,
    `A ${corner} ${corner} 0 0 1 ${polar(INNER, to - innerAngle)}`,
    `A ${INNER} ${INNER} 0 ${large(to - from - 2 * innerAngle)} 0 ${polar(INNER, from + innerAngle)}`,
    `A ${corner} ${corner} 0 0 1 ${polar(innerEdge, from)}`,
    "Z",
  ].join(" ");
}

// The whole ring, for a lone segment: it has no ends to round.
const RING = [OUTER, INNER]
  .map(
    (r) =>
      `M ${CENTER - r} ${CENTER} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0 Z`,
  )
  .join(" ");

const supported = typeof navigator.storage?.estimate === "function";

// The dev menu can show made-up figures instead, to try the layout.
export const DEV_STORAGE_KEY = "dev:storage";
const GB = 1024 ** 3;
const fakes: Record<string, { estimate: Estimate; parts: StorageParts }> = {
  half: {
    estimate: { usage: 8.2 * GB, quota: 20 * GB },
    parts: { assetsInUse: 6.1 * GB, assetsUnused: 1.3 * GB, boards: 0.18 * GB },
  },
  full: {
    estimate: { usage: 9.6 * GB, quota: 10 * GB },
    parts: { assetsInUse: 7.4 * GB, assetsUnused: 1.6 * GB, boards: 0.24 * GB },
  },
  // Chrome's quota is a share of the disk, so most of it is free.
  bigQuota: {
    estimate: { usage: 3.1 * GB, quota: 238 * GB },
    parts: { assetsInUse: 2.4 * GB, assetsUnused: 0.4 * GB, boards: 0.09 * GB },
  },
};
const fake = import.meta.env.DEV
  ? fakes[localStorage.getItem(DEV_STORAGE_KEY) ?? ""]
  : undefined;

// The segments sweep in one after another the first time the ring shows
// after the app loads, not on coming back from a board.
let introduced = false;
// Time the sweep spends on the segments, shared out by their size, in ms.
const SWEEP = 600;
const MIN_SWEEP = 80;
// Rest at each gap.
const PAUSE = 40;
// How far a segment's sweep mask reaches past its ends, to cover its
// border.
const BLEED = BORDER / INNER;

// An arc midway across the ring, as two halves so neither is ambiguous.
function arcPath(from: number, to: number) {
  const half = (from + to) / 2;
  return [
    `M ${polar(MIDDLE, from)}`,
    `A ${MIDDLE} ${MIDDLE} 0 0 1 ${polar(MIDDLE, half)}`,
    `A ${MIDDLE} ${MIDDLE} 0 0 1 ${polar(MIDDLE, to)}`,
  ].join(" ");
}

async function estimateStorage(): Promise<Estimate> {
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  return { usage, quota };
}

// How much of the browser's storage the app uses: a ring split by what it
// is, beside a list of the same figures. Used and free come from the
// browser's estimate; the split is counted from the app's own rows, and
// "other" is what the estimate has beyond them. Until the split is counted,
// the ring shows only used and free.
export function StorageOverview() {
  const { t, i18n } = useTranslation();
  const hatchId = useId();
  const maskId = useId();
  // Until the first segments have swept in; ones drawn later (the split,
  // once counted) just show.
  const [introducing, setIntroducing] = useState(() => !introduced);
  useEffect(() => {
    introduced = true;
  }, []);
  const [estimate, setEstimate] = useState(fake?.estimate);
  const [parts, setParts] = useState(fake?.parts);

  // Counted again as any tab changes the boards or what they store.
  useEffect(() => {
    if (!supported || fake) return;
    let cancelled = false;
    void estimateStorage().then((estimate) => {
      if (!cancelled) setEstimate(estimate);
    });
    const subscription = liveQuery(measureStorage).subscribe({
      next: (parts) =>
        void estimateStorage().then((estimate) => {
          if (cancelled) return;
          setEstimate(estimate);
          setParts(parts);
        }),
      error: (error) => console.error(error),
    });
    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  if (!supported) return null;

  const size = (bytes: number) => formatSize(bytes, i18n.language);
  const known = parts
    ? parts.assetsInUse + parts.assetsUnused + parts.boards
    : 0;
  // The estimate may round, or lag behind a removal.
  const used = Math.max(estimate?.usage ?? 0, known);
  const free = Math.max((estimate?.quota ?? 0) - used, 0);
  // Without a fill class, a segment is drawn hatched.
  const segments = [
    ...(parts
      ? [
          {
            label: t("home.storage.assetsInUse"),
            bytes: parts.assetsInUse,
            fill: "fill-iris-400",
            border: "stroke-zinc-700/80",
            swatch: "bg-iris-400",
          },
          {
            label: t("home.storage.assetsUnused"),
            bytes: parts.assetsUnused,
            fill: "fill-iris-300",
            border: "stroke-zinc-700/80",
            swatch: "bg-iris-300",
          },
          {
            label: t("home.storage.boards"),
            bytes: parts.boards,
            fill: "fill-iris-500",
            border: "stroke-zinc-700/80",
            swatch: "bg-iris-500",
          },
          {
            label: t("home.storage.other"),
            bytes: used - known,
            fill: "fill-zinc-500",
            border: "stroke-zinc-700/80",
            swatch: "bg-zinc-500",
          },
        ]
      : [
          {
            label: t("home.storage.used"),
            bytes: used,
            fill: "fill-iris-400",
            border: "stroke-zinc-700/80",
            swatch: "bg-iris-400",
          },
        ]),
    {
      label: t("home.storage.free"),
      bytes: free,
      fill: undefined,
      border: "stroke-zinc-700/50",
      swatch:
        // The ring's hatch, same colors and lean, but denser: at the ring's
        // spacing a 10px swatch would hold only one line.
        "bg-[repeating-linear-gradient(135deg,var(--color-zinc-800)_0_1px,var(--color-zinc-700)_1px_3px)]",
    },
  ];

  // Segments too short to see are left out, rather than drawn as a sliver
  // between two gaps; the list still has their figures.
  const drawn =
    used + free > 0
      ? segments.filter(
          (s) =>
            (s.bytes / (used + free)) * 2 * Math.PI * MIDDLE - GAP >=
            MIN_LENGTH,
        )
      : [];
  const total = drawn.reduce((sum, s) => sum + s.bytes, 0);
  let start = 0;
  let delay = 0;

  return (
    <section className="w-full rounded-lg border border-zinc-800 bg-card px-6 py-4 sm:w-auto">
      <h2 className="mb-3 text-[0.8125rem] font-semibold">
        {t("home.storage.title")}
      </h2>
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:justify-between sm:gap-10">
        <div className="relative shrink-0">
          <svg
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            className="size-32 -scale-y-100 -rotate-90"
            aria-hidden
          >
            <defs>
              <pattern
                id={hatchId}
                width="6"
                height="6"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="6" height="6" className="fill-zinc-700" />
                <line y2="6" strokeWidth="1.5" className="stroke-zinc-800" />
              </pattern>
            </defs>
            {drawn.map((segment, i) => {
              const span = (segment.bytes / total) * 2 * Math.PI;
              const from = start + GAP_ANGLE / 2;
              const to = from + span - GAP_ANGLE;
              start += span;
              const duration = Math.max(
                (SWEEP * span) / (2 * Math.PI),
                MIN_SWEEP,
              );
              const wait = delay;
              delay += duration + PAUSE;
              const lone = drawn.length === 1;
              return (
                <Fragment key={segment.label}>
                  {introducing && (
                    <mask id={`${maskId}${i}`}>
                      <path
                        d={
                          lone
                            ? arcPath(0, 2 * Math.PI)
                            : arcPath(from - BLEED, to + BLEED)
                        }
                        fill="none"
                        stroke="white"
                        strokeWidth={STROKE + 2 * BORDER}
                        pathLength={1}
                        strokeDasharray="1 1"
                        className="animate-segment-sweep"
                        style={{
                          animationDuration: `${duration}ms`,
                          animationDelay: `${wait}ms`,
                        }}
                        onAnimationEnd={
                          i === drawn.length - 1
                            ? () => setIntroducing(false)
                            : undefined
                        }
                      />
                    </mask>
                  )}
                  <path
                    d={lone ? RING : segmentPath(from, to)}
                    fillRule="evenodd"
                    fill={segment.fill ? undefined : `url(#${hatchId})`}
                    strokeWidth={BORDER}
                    mask={introducing ? `url(#${maskId}${i})` : undefined}
                    // Under Reduce Motion, a fade instead of the sweep.
                    className={cn(
                      segment.fill,
                      segment.border,
                      introducing &&
                        "motion-reduce:animate-fade-in motion-reduce:mask-none",
                    )}
                  >
                    <title>{`${segment.label}: ${size(segment.bytes)}`}</title>
                  </path>
                </Fragment>
              );
            })}
          </svg>
          {estimate && (
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono text-[0.9375rem] font-semibold tabular-nums">
                {size(used)}
              </span>
              <span className="text-[0.6875rem] text-zinc-400">
                {t("home.storage.ofQuota", { quota: size(estimate.quota) })}
              </span>
            </div>
          )}
        </div>
        {estimate && (
          <ul className="flex w-full min-w-0 flex-1 flex-col gap-1 sm:w-auto">
            {segments.map((segment) => (
              <li
                key={segment.label}
                className="flex items-center gap-2 border-b border-dashed border-zinc-700/70 pb-1 text-xs last:border-b-0 sm:w-60"
              >
                <span
                  className={cn("size-2.5 shrink-0 rounded-xs", segment.swatch)}
                />
                <span className="min-w-0 flex-1 truncate">{segment.label}</span>
                <span className="font-mono text-zinc-400 tabular-nums">
                  {size(segment.bytes)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
