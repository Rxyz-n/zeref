// Bytes in the largest unit of KB, MB and GB that makes at least 1, in
// `language`. A size that would show as 1000 or more of a unit shows in the
// next one ("0.99 GB", not "1,010.6 MB"), as file managers do.
export function formatSize(bytes: number, language: string) {
  const units = ["kilobyte", "megabyte", "gigabyte"];
  let power = Math.min(
    Math.max(Math.floor(Math.log(bytes) / Math.log(1024)), 1),
    3,
  );
  // Rounded as shown, to one decimal. Below 1 of the next unit, with two
  // decimals: one would round 0.99 up to 1.
  const next = power < 3 && Math.round((bytes / 1024 ** power) * 10) >= 10000;
  if (next) power++;
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: units[power - 1],
    maximumFractionDigits: next ? 2 : 1,
  }).format(bytes / 1024 ** power);
}
