const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 60 * 60 * 1000],
  ["month", 30 * 24 * 60 * 60 * 1000],
  ["week", 7 * 24 * 60 * 60 * 1000],
  ["day", 24 * 60 * 60 * 1000],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
];

// How long ago `time` (ms since epoch) was, as "3 hours ago" in `language`;
// "now" under a minute.
export function formatTimeAgo(time: number, language: string) {
  const format = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  const elapsed = Date.now() - time;
  for (const [unit, ms] of UNITS) {
    if (elapsed >= ms) return format.format(-Math.floor(elapsed / ms), unit);
  }
  return format.format(0, "second");
}
