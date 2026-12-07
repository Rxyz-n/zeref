// Bytes in the largest unit of KB, MB and GB that makes at least 1, in
// `language`.
export function formatSize(bytes: number, language: string) {
  const units = ["kilobyte", "megabyte", "gigabyte"];
  const power = Math.min(
    Math.max(Math.floor(Math.log(bytes) / Math.log(1024)), 1),
    3,
  );
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: units[power - 1],
    maximumFractionDigits: 1,
  }).format(bytes / 1024 ** power);
}
